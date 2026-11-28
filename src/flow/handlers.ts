import { randomBytes } from "node:crypto";
import type { Bot } from "grammy";
import type { MaybeInaccessibleMessage } from "grammy/types";
import { sql } from "kysely";
import {
  type ActiveContest,
  credit,
  ensureParticipant,
  friendsOf,
  getParticipant,
  setLocale,
  upsertUser,
} from "../contest/service.js";
import { ensurePrizeLink } from "../contest/prize.js";
import type { ParticipantWithUser } from "../db/types.js";
import type { Deps } from "../deps.js";
import { P } from "../tg/gateway.js";
import { escapeHtml, sha256, truncate } from "../util.js";
import {
  friendsView,
  gateView,
  isLocale,
  languageView,
  leaderboardView,
  type Locale,
  type MenuAction,
  menuAction,
  menuKeyboard,
  pickLocale,
  progressBar,
  render,
  sponsorNames,
  introView,
  statusView,
  textsOf,
  type View,
} from "./texts.js";

/** Telegram's limit for a picture caption. Longer views are sent as plain text instead. */
const CAPTION_MAX = 1024;

/**
 * Update handlers. Two rules keep the poll loop fast and replay-safe:
 *
 * 1. A handler awaits only the database. Telegram calls are queued (tg.fire / tg.answer),
 *    never awaited, so a slow or rate-limited API cannot stall a batch.
 * 2. A handler may run twice for the same update. State changes are conditional or
 *    idempotent; the worst a replay does is send a message again.
 */
export function registerHandlers(bot: Bot, d: Deps): void {
  const { cfg, db, tg, cache, member, cooldown, log, leaderboard } = d;
  const dm = bot.chatType("private");
  const localeOfP = (p: ParticipantWithUser): Locale => pickLocale(p.locale, p.lang, cfg.DEFAULT_LOCALE);

  /**
   * Shows a view: edits the message the user clicked on, or sends a new one.
   * A message with a picture can only have its caption edited.
   */
  const show = (chatId: number, v: View, msg?: MaybeInaccessibleMessage) => {
    // Only inline buttons can be put on an edited message; a menu keyboard needs a new one.
    // An edit cannot add or remove a picture either: when the view wants one and the
    // message has none (or the other way round), a new message is sent instead.
    if (msg && "inline_keyboard" in v.markup) {
      const isPhoto = "photo" in msg && msg.photo !== undefined;
      const wantsPhoto = !!v.photo && v.text.length <= CAPTION_MAX;
      const inline = v.markup;
      if (isPhoto === wantsPhoto) {
        if (!isPhoto) return tg.fire(tg.edit(msg.chat.id, msg.message_id, v.text, inline));
        return tg.fire(tg.editCaption(msg.chat.id, msg.message_id, v.text, inline));
      }
    }
    if (v.photo && v.text.length <= CAPTION_MAX) {
      return tg.fire(tg.sendPhoto(chatId, v.photo, v.text, { markup: v.markup, priority: P.START }));
    }
    tg.fire(tg.send(chatId, v.text, { markup: v.markup, priority: P.START }));
  };

  const home = (a: ActiveContest, p: ParticipantWithUser, locale: Locale): View =>
    p.verified_at ? introView(a, locale) : gateView(a, locale);

  /**
   * Puts the menu buttons above the message field. A message carries either inline buttons
   * or this keyboard, so it rides on a short message of its own after the card. Sent below
   * new users' replies in the queue: during a spike it waits rather than delaying them.
   */
  const sendMenu = (userId: number, contest: ActiveContest["contest"] | null, locale: Locale, priority: number = P.NOTICE) =>
    tg.fire(tg.send(userId, textsOf(contest, locale).menu_ready, { markup: menuKeyboard(contest, locale), priority }));

  /** A view with the menu keyboard in place of its (empty) inline markup. */
  const withMenu = (v: View, contest: ActiveContest["contest"] | null, locale: Locale): View => ({
    ...v,
    markup: menuKeyboard(contest, locale),
  });

  /** Shared start of every button handler: cooldown, active contest, participant. */
  async function context(cb: string, userId: number, key: string, fallback: Locale) {
    if (cooldown.active(`${key}:${userId}`)) {
      tg.answer(cb, textsOf(null, fallback).wait);
      return null;
    }
    cooldown.set(`${key}:${userId}`, cfg.CHECK_COOLDOWN_MS);
    const a = await cache.active();
    if (!a) {
      tg.answer(cb, textsOf(null, fallback).no_contest, true);
      return null;
    }
    const p = await getParticipant(db, a.contest.id, userId);
    if (!p) {
      tg.answer(cb, textsOf(a.contest, fallback).press_start, true);
      return null;
    }
    return { a, p, locale: localeOfP(p) };
  }

  /** Language for answers sent before the participant row is loaded. */
  const quickLocale = (code: string | undefined): Locale => pickLocale(null, code, cfg.DEFAULT_LOCALE);

  dm.command("start", async (ctx) => {
    const user = ctx.from;
    if (cooldown.active(`start:${user.id}`)) return;

    const u = await upsertUser(db, user);
    const locale = pickLocale(u.locale, u.lang, cfg.DEFAULT_LOCALE);
    const a = await cache.active();
    if (!a) {
      tg.fire(tg.send(user.id, textsOf(null, locale).no_contest, { priority: P.START }));
    } else {
      const p = await ensureParticipant(db, a.contest.id, user.id, ctx.match.trim());
      if (p.verified_at) {
        show(user.id, introView(a, locale));
        sendMenu(user.id, a.contest, locale, P.START);
      } else {
        show(user.id, gateView(a, locale));
      }
    }
    // Set last: if anything above threw, the retry must not be swallowed by the cooldown.
    cooldown.set(`start:${user.id}`, cfg.START_COOLDOWN_MS);
  });

  dm.command("admin", async (ctx) => {
    if (!cfg.ADMIN_IDS.includes(ctx.from.id)) return;
    const token = randomBytes(32).toString("base64url");
    await sql`
      INSERT INTO admin_login_tokens (token_hash, tg_id, expires_at)
      VALUES (${sha256(token)}, ${ctx.from.id}, now() + interval '5 minutes')
    `.execute(db);
    const url = `${cfg.PUBLIC_URL}/admin/login?token=${token}`;
    tg.fire(
      tg.send(ctx.from.id, `Admin sign-in link, valid for 5 minutes, single use:\n${escapeHtml(url)}`, {
        priority: P.IMPORTANT,
      }),
    );
  });

  // Ends every admin panel session at once, for when a sign-in alert shows a login nobody made.
  dm.command("signout_all", async (ctx) => {
    if (!cfg.ADMIN_IDS.includes(ctx.from.id)) return;
    const gone = await sql`DELETE FROM admin_sessions`.execute(db);
    await sql`DELETE FROM admin_login_tokens WHERE used_at IS NULL`.execute(db);
    await sql`
      INSERT INTO audit_log (admin_tg_id, action, detail)
      VALUES (${ctx.from.id}, 'signout_all', ${JSON.stringify({ sessions: Number(gone.numAffectedRows ?? 0) })}::jsonb)
    `.execute(db);
    tg.fire(
      tg.send(
        ctx.from.id,
        `✅ Ended ${Number(gone.numAffectedRows ?? 0)} panel session(s) and cancelled unused sign-in links. Send /admin to sign in again.`,
        { priority: P.IMPORTANT },
      ),
    );
  });

  bot.callbackQuery("check", async (ctx) => {
    const userId = ctx.from.id;
    const cb = ctx.callbackQuery.id;
    const msg = ctx.callbackQuery.message;
    const c = await context(cb, userId, "check", quickLocale(ctx.from.language_code));
    if (!c) return;
    const { a, p, locale } = c;
    const t = textsOf(a.contest, locale);

    if (p.verified_at) {
      tg.answer(cb);
      return show(userId, introView(a, locale), msg);
    }

    const local = await member.check(userId, a.sponsors);
    if (local.unknown.length === 0) {
      // Everything was known locally: finish inside the handler, no Telegram lookup.
      if (local.missing.length > 0) {
        // Only a popup: answering a click is cheap, while an edit would take a slot of the
        // 30-per-second send limit that new users are waiting for during a spike.
        return tg.answer(cb, truncate(render(t.not_subscribed, { channels: sponsorNames(local.missing) }), 200), true);
      }
      tg.answer(cb);
      return verified(a, p, msg);
    }

    // Some channels need a getChatMember call. Answer the click now and finish later;
    // the handler returns immediately so the batch is not held up.
    tg.answer(cb, t.checking);
    void member
      .resolve(userId, local.unknown)
      .then((more) => {
        const missing = [...local.missing, ...more];
        if (missing.length > 0) return show(userId, gateView(a, locale, missing), msg);
        return verified(a, p, msg);
      })
      .catch((err) => log.warn({ err, userId }, "membership lookup failed"));
  });

  /**
   * Shared start of the menu commands: cooldown, user language, active contest and the
   * participant row. Replies itself (no contest, not started) and returns null when it did.
   */
  async function commandContext(from: { id: number; language_code?: string; first_name: string; username?: string }, key: string) {
    if (cooldown.active(`${key}:${from.id}`)) return null;
    cooldown.set(`${key}:${from.id}`, cfg.CHECK_COOLDOWN_MS);
    const u = await upsertUser(db, from);
    const locale = pickLocale(u.locale, u.lang, cfg.DEFAULT_LOCALE);
    const a = await cache.active();
    if (!a) {
      tg.fire(tg.send(from.id, textsOf(null, locale).no_contest, { priority: P.START }));
      return null;
    }
    const p = await getParticipant(db, a.contest.id, from.id);
    if (!p) {
      tg.fire(tg.send(from.id, textsOf(a.contest, locale).press_start, { priority: P.START }));
      return null;
    }
    return { a, p, locale };
  }

  type From = { id: number; language_code?: string; first_name: string; username?: string };

  /** The menu's actions, reached by a command (/top) or by a button of the menu keyboard. */
  const actions: Record<MenuAction, (from: From) => Promise<void>> = {
    async link(from) {
      const c = await commandContext(from, "link");
      if (!c) return;
      const { a, p, locale } = c;
      const qualified = p.qualified_at !== null && p.disqualified_at === null;
      // A qualified participant without their own prize link yet (it is made when they
      // qualify; this covers a prize chat set later): make it, then show the card.
      if (qualified && !p.prize_invite_link && !p.prize_link_used_at && a.contest.prize_chat_id) {
        void ensurePrizeLink(d, a.contest, p)
          .then((link) => show(from.id, statusView(a, { ...p, prize_invite_link: link }, d.me.username, locale)))
          .catch((err) => log.warn({ err }, "prize link failed"));
        return;
      }
      show(from.id, statusView(a, p, d.me.username, locale));
    },
    async top(from) {
      const c = await commandContext(from, "top");
      if (!c) return;
      const { a, p, locale } = c;
      const top = await leaderboard.top(a.contest.id);
      const counted = p.verified_at !== null && p.disqualified_at === null;
      const me = counted ? { rank: await leaderboard.rank(a.contest.id, p.invite_count), count: p.invite_count } : null;
      show(from.id, withMenu(leaderboardView(a, locale, top, me), a.contest, locale));
    },
    async friends(from) {
      const c = await commandContext(from, "friends");
      if (!c) return;
      const { rows, total } = await friendsOf(db, c.p.id);
      show(from.id, withMenu(friendsView(c.a, c.locale, rows, total), c.a.contest, c.locale));
    },
    async lang(from) {
      const u = await upsertUser(db, from);
      const a = await cache.active();
      show(from.id, languageView(a?.contest ?? null, pickLocale(u.locale, u.lang, cfg.DEFAULT_LOCALE)));
    },
    async help(from) {
      if (cooldown.active(`help:${from.id}`)) return;
      cooldown.set(`help:${from.id}`, cfg.START_COOLDOWN_MS);
      const u = await upsertUser(db, from);
      const a = await cache.active();
      const locale = pickLocale(u.locale, u.lang, cfg.DEFAULT_LOCALE);
      let text = textsOf(a?.contest ?? null, locale).help;
      if (cfg.ADMIN_IDS.includes(from.id)) {
        text +=
          "\n\n<b>Admin</b>\n/admin — one-time sign-in link to the panel\n/signout_all — end every panel session\n/connect — send in a group to list it in the panel";
      }
      tg.fire(tg.send(from.id, text, { priority: P.START, markup: a ? menuKeyboard(a.contest, locale) : undefined }));
    },
  };

  dm.command(["link", "me", "progress"], (ctx) => actions.link(ctx.from));
  dm.command(["top", "rating", "reyting"], (ctx) => actions.top(ctx.from));
  dm.command(["friends", "dostlar"], (ctx) => actions.friends(ctx.from));
  dm.command(["lang", "language", "til", "yazyk"], (ctx) => actions.lang(ctx.from));
  dm.command("help", (ctx) => actions.help(ctx.from));

  // The button under the introduction: sends the link card as a new message, so the
  // rules stay readable above it.
  bot.callbackQuery("link", async (ctx) => {
    tg.answer(ctx.callbackQuery.id);
    await actions.link(ctx.from);
  });

  // A press of a menu keyboard button arrives as plain text with the button's label.
  dm.on("message:text", async (ctx, next) => {
    const a = await cache.active();
    const action = menuAction(a?.contest ?? null, ctx.message.text);
    if (!action) return next();
    await actions[action](ctx.from);
  });

  bot.callbackQuery(/^lang:(\w+)$/, async (ctx) => {
    const cb = ctx.callbackQuery.id;
    const chosen = ctx.match[1];
    if (!isLocale(chosen)) return tg.answer(cb);
    await upsertUser(db, ctx.from);
    await setLocale(db, ctx.from.id, chosen);
    tg.answer(cb, "✓");
    const a = await cache.active();
    if (!a) return show(ctx.from.id, { text: textsOf(null, chosen).no_contest, markup: { inline_keyboard: [] } }, ctx.callbackQuery.message);
    const p = await getParticipant(db, a.contest.id, ctx.from.id);
    if (!p) return show(ctx.from.id, gateView(a, chosen), ctx.callbackQuery.message);
    show(ctx.from.id, home(a, p, chosen), ctx.callbackQuery.message);
    if (p.verified_at) sendMenu(ctx.from.id, a.contest, chosen, P.EDIT);
  });

  // Any other button (for example from a message of an old contest): just stop the spinner.
  bot.on("callback_query", (ctx) => tg.answer(ctx.callbackQuery.id));

  // Anything else in a private chat: an unknown command, text, a sticker, a photo.
  // One short pointer per user per minute at most, and dropped under load: it must
  // never compete with replies people are waiting for.
  dm.on("message", async (ctx) => {
    const id = ctx.from.id;
    if (cooldown.active(`unknown:${id}`)) return;
    cooldown.set(`unknown:${id}`, 60_000);
    const a = await cache.active();
    tg.fire(
      tg.send(id, textsOf(a?.contest ?? null, quickLocale(ctx.from.language_code)).unknown, {
        markup: a ? menuKeyboard(a.contest, quickLocale(ctx.from.language_code)) : undefined,
        priority: P.NOTICE,
        maxAgeMs: cfg.NOTICE_MAX_AGE_MS,
      }),
    );
  });

  bot.on("chat_join_request", async (ctx) => {
    const r = ctx.chatJoinRequest;
    // The worker decides; here we only record the request so it survives a restart.
    await sql`
      INSERT INTO join_requests (chat_id, user_id, user_chat_id, requested_at, invite_link)
      VALUES (${r.chat.id}, ${r.from.id}, ${r.user_chat_id}, to_timestamp(${r.date}), ${r.invite_link?.invite_link ?? null})
      ON CONFLICT (chat_id, user_id, requested_at) DO NOTHING
    `.execute(db);
  });

  bot.on("my_chat_member", async (ctx) => {
    const { chat, new_chat_member: m } = ctx.myChatMember;
    if (chat.type === "private") {
      // The user blocked or unblocked the bot.
      const blocked = m.status === "kicked";
      await sql`
        UPDATE users SET blocked_at = ${blocked ? sql`now()` : null} WHERE tg_id = ${chat.id}
      `.execute(db);
      return;
    }
    const isAdmin = m.status === "administrator" || m.status === "creator";
    await rememberChat(chat, m);
    const changed = await sql<{ title: string }>`
      UPDATE sponsor_channels s SET health = ${isAdmin ? "ok" : "bot_not_admin"}
        FROM contests c
       WHERE s.contest_id = c.id AND c.status <> 'finished' AND s.chat_id = ${chat.id}
         AND s.health <> ${isAdmin ? "ok" : "bot_not_admin"}
      RETURNING s.title
    `.execute(db);
    if (changed.rows.length === 0) return;
    cache.invalidate();
    const title = escapeHtml(changed.rows[0]!.title);
    d.alert(
      `sponsor:${chat.id}:${isAdmin}`,
      isAdmin
        ? `✅ The bot is an admin in sponsor channel <b>${title}</b> again. Subscription checks for it are back on.`
        : `⚠️ The bot is no longer an admin in sponsor channel <b>${title}</b>. Subscription checks for it are skipped until this is fixed.`,
    );
  });

  /** Records a group or channel the bot is in, so the admin panel can offer it in a list. */
  async function rememberChat(
    chat: { id: number; type: string; title?: string; username?: string },
    m: { status: string } & Partial<{ can_invite_users: boolean }>,
  ): Promise<void> {
    const canInvite = m.status === "creator" || m.can_invite_users === true;
    await sql`
      INSERT INTO bot_chats (chat_id, title, type, username, status, can_invite)
      VALUES (${chat.id}, ${chat.title ?? String(chat.id)}, ${chat.type}, ${chat.username ?? null}, ${m.status}, ${canInvite})
      ON CONFLICT (chat_id) DO UPDATE
        SET title = EXCLUDED.title, type = EXCLUDED.type, username = EXCLUDED.username,
            status = EXCLUDED.status, can_invite = EXCLUDED.can_invite, updated_at = now()
    `.execute(db);
  }

  // For a group the bot joined before it started recording chats: an admin sends
  // /connect in the group, and the bot looks up its own rights there.
  bot.chatType(["group", "supergroup"]).command("connect", async (ctx) => {
    if (!cfg.ADMIN_IDS.includes(ctx.from?.id ?? 0)) return;
    const m = await tg.getChatMember(ctx.chat.id, d.me.id);
    await rememberChat(ctx.chat, m as { status: string; can_invite_users?: boolean });
    const ok = m.status === "administrator" || m.status === "creator";
    tg.fire(
      tg.send(
        ctx.from!.id,
        ok
          ? `✅ <b>${escapeHtml(ctx.chat.title)}</b> now appears in the admin panel's chat list.`
          : `⚠️ The bot is not an administrator in <b>${escapeHtml(ctx.chat.title)}</b>. Make it an admin, then send /connect there again.`,
        { priority: P.IMPORTANT },
      ),
    );
  });

  /**
   * "Your friend Aziz joined all sponsor channels and was counted". The first one goes out
   * at once; friends counted during the next NOTICE_COALESCE_MS are named together in one
   * message, so a referrer whose link spreads fast is not flooded (and the 30-per-second
   * send limit is kept for people waiting on the bot). Notices are dropped, not delayed,
   * when the send queue is long.
   */
  const pendingNotices = new Map<number, { names: string[]; count: number; locale: Locale; a: ActiveContest }>();

  function sendNotice(a: ActiveContest, userId: number, locale: Locale, names: string[], count: number) {
    const required = a.contest.required_invites;
    const shown = names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3}` : "");
    tg.fire(
      tg.send(
        userId,
        render(textsOf(a.contest, locale).notice, { name: shown, count, required, bar: progressBar(count, required) }),
        { priority: P.NOTICE, maxAgeMs: cfg.NOTICE_MAX_AGE_MS, markup: menuKeyboard(a.contest, locale) },
      ),
    );
  }

  function notifyReferrer(
    a: ActiveContest,
    ref: { userId: number; inviteCount: number; locale: Locale },
    friend: { user_id: number },
  ) {
    void friendName(friend.user_id).then((name) => {
      const waiting = pendingNotices.get(ref.userId);
      if (waiting) {
        waiting.names.push(name);
        waiting.count = Math.max(waiting.count, ref.inviteCount);
        return;
      }
      if (!cooldown.active(`notice:${ref.userId}`)) {
        cooldown.set(`notice:${ref.userId}`, cfg.NOTICE_COALESCE_MS);
        return sendNotice(a, ref.userId, ref.locale, [name], ref.inviteCount);
      }
      // Inside the quiet window: collect, and send one message when it ends.
      pendingNotices.set(ref.userId, { names: [name], count: ref.inviteCount, locale: ref.locale, a });
      setTimeout(() => {
        const batch = pendingNotices.get(ref.userId);
        pendingNotices.delete(ref.userId);
        if (!batch) return;
        cooldown.set(`notice:${ref.userId}`, cfg.NOTICE_COALESCE_MS);
        sendNotice(batch.a, ref.userId, batch.locale, batch.names, batch.count);
      }, cfg.NOTICE_COALESCE_MS).unref();
    });
  }

  async function friendName(userId: number): Promise<string> {
    const r = await sql<{ first_name: string | null; username: string | null }>`
      SELECT first_name, username FROM users WHERE tg_id = ${userId}
    `.execute(db);
    const u = r.rows[0];
    return truncate((u?.first_name ?? "").trim() || (u?.username ? `@${u.username}` : "—"), 24);
  }

  /** The user passed the gate: credit the referrer (once) and show the introduction. */
  async function verified(a: ActiveContest, p: ParticipantWithUser, msg?: MaybeInaccessibleMessage): Promise<void> {
    const result = await credit(db, a.contest, p.id, cfg.DEFAULT_LOCALE);
    const fresh = (await getParticipant(db, a.contest.id, p.user_id)) ?? p;
    show(p.user_id, introView(a, localeOfP(fresh)), msg);
    if (result.verifiedNow) sendMenu(p.user_id, a.contest, localeOfP(fresh));

    const ref = result.referrer;
    // A referrer who just qualified gets the durable outbox message instead of a notice.
    if (!ref || ref.qualifiedNow) return;
    notifyReferrer(a, ref, fresh);
  }
}
