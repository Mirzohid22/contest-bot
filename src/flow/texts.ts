import type { InlineKeyboardButton, InlineKeyboardMarkup, ReplyKeyboardMarkup } from "grammy/types";
import type { ActiveContest } from "../contest/service.js";
import type { Contest, Participant, Sponsor } from "../db/types.js";
import { escapeHtml, truncate } from "../util.js";

export const LOCALES = ["uz", "ru", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_NAMES: Record<Locale, string> = {
  uz: "🇺🇿 Oʻzbekcha",
  ru: "🇷🇺 Русский",
  en: "🇬🇧 English",
};

export const isLocale = (s: unknown): s is Locale => typeof s === "string" && (LOCALES as readonly string[]).includes(s);

/**
 * The language to talk to a user in: the one they picked in the bot, else their Telegram
 * language if we have it, else the bot's default.
 */
export function pickLocale(chosen: string | null | undefined, telegram: string | null | undefined, fallback: Locale): Locale {
  if (isLocale(chosen)) return chosen;
  const tg = (telegram ?? "").slice(0, 2).toLowerCase();
  if (tg === "uz" || tg === "ru") return tg;
  return fallback;
}

/**
 * Message templates per language. Each contest can override any key per language through
 * the admin panel (stored in contests.texts as {"uz": {...}, ...}). Templates are Telegram
 * HTML; {placeholders} are filled in and escaped.
 */
const uz = {
  no_contest: "Hozircha faol tanlov yoʻq. Keyinroq qayta urinib koʻring.",
  gate: "👋 <b>{title}</b> tanloviga xush kelibsiz!\n\nIshtirok etish uchun quyidagi kanallarga obuna boʻling, soʻng «{btn_check}» tugmasini bosing:",
  gate_missing: "⚠️ ❌ belgisi bor kanallarga hali obuna boʻlmagansiz.",
  not_subscribed: "Hali obuna boʻlmagansiz: {channels}",
  checking: "Obunalar tekshirilmoqda…",
  wait: "Bir necha soniyadan soʻng qayta urinib koʻring.",
  press_start: "Iltimos, avval /start buyrugʻini yuboring.",
  intro:
    "✅ Obunangiz tasdiqlandi!\n\n<b>{title}</b> tanlovida ishtirok etish bepul.\n\nBot sizga shaxsiy taklif havolasini beradi. Uni doʻstlaringizga yuboring: havola orqali botga kirib, barcha kanallarga obuna boʻlgan har bir doʻstingiz uchun sizga +1 ball beriladi. <b>{required}</b> ball toʻplaganingizda bot sizga yopiq kanal havolasini avtomatik yuboradi.\n\nQuyidagi tugmani bosing va taklif havolangizni oling 👇",
  status:
    "🏆 <b>{title}</b>\n\n{bar}  <b>{count}/{required}</b>\nYana <b>{left}</b> ta doʻstingizni taklif qiling!\n\n🔗 Shaxsiy havolangiz:\n{link}\n\n<i>Doʻstingiz havolangiz orqali botga kirib, barcha kanallarga obuna boʻlgach hisoblanadi.</i>",
  status_qualified:
    "🎉 <b>{title}</b>\n\n{bar}  <b>{count}/{required}</b>\nShartlar bajarildi! Yopiq kanalga qoʻshilish uchun pastdagi tugmani bosing.\n\n🔗 Shaxsiy havolangiz:\n{link}",
  qualified:
    "🎉 Tabriklaymiz! Siz <b>{title}</b> tanlovi shartlarini bajardingiz.\n\nPastdagi tugmani bosing va yopiq kanalga qoʻshilish soʻrovini yuboring — u avtomatik tasdiqlanadi. Havola faqat siz uchun va bir marta ishlaydi.",
  notice: "🎉 Tabriklaymiz! Doʻstingiz <b>{name}</b> barcha homiy kanallarga obuna boʻldi va hisoblandi.\n{bar}  <b>{count}/{required}</b>",
  declined: "Soʻrovingiz rad etildi: siz hali tanlov shartlarini bajarmagansiz.\n\nIshtirok etish uchun {bot_link} ni oching.",
  declined_sponsors:
    "Soʻrovingiz rad etildi: siz homiy kanallardan chiqib ketgansiz.\n\nQayta obuna boʻling va soʻrovni yana yuboring.",
  declined_not_yours:
    "Soʻrovingiz rad etildi: bu havola boshqa ishtirokchiga tegishli. Har bir gʻolib oʻz havolasini oladi.\n\nIshtirok etish uchun {bot_link} ni oching.",
  share_text: "Mening havolam orqali tanlovda ishtirok eting!",
  top_title: "🏅 <b>Eng faol ishtirokchilar</b>",
  top_empty: "Hozircha hech kim doʻst taklif qilmagan. Birinchi boʻling!",
  top_you: "Sizning oʻrningiz: <b>#{rank}</b> · {count} ta doʻst",
  friends_title: "👥 <b>Siz taklif qilgan doʻstlar</b> ({total})",
  friends_empty: "Hali hech kim yoʻq. Havolangizni doʻstlaringizga yuboring!",
  friends_legend: "✅ hisoblandi · ⏳ kanallarga hali obuna boʻlmagan",
  friends_more: "…va yana {n} ta",
  lang_pick: "🌐 Tilni tanlang:",
  help:
    "ℹ️ <b>Qanday ishtirok etiladi</b>\n\n1. /start ni bosing va homiy kanallarga obuna boʻling.\n2. «Obuna boʻldim» tugmasini bosing, soʻng «Taklif havolamni olish» tugmasi bilan shaxsiy havolangizni oling.\n3. Havolani doʻstlaringizga yuboring. Doʻst havola orqali botga kirib, kanallarga obuna boʻlgach hisoblanadi.\n4. Kerakli sondagi doʻstni taklif qilsangiz, yopiq kanalga kirish uchun shaxsiy havola keladi.\n\n<b>Buyruqlar</b>\n/start — tanlov\n/link — havolangiz va natijangiz\n/top — reyting va oʻrningiz\n/friends — taklif qilgan doʻstlaringiz\n/lang — tilni oʻzgartirish\n/help — shu yordam",
  unknown: "Bu buyruqni tushunmadim. Tanlovni ochish uchun /start, yordam uchun /help ni bosing.",
  winner: "🏆 Tabriklaymiz! Siz <b>{title}</b> tanlovi gʻoliblaridan birisiz ({place}-oʻrin). Tez orada siz bilan bogʻlanamiz.",
  declined_use_own:
    "Soʻrovingiz rad etildi: yopiq kanalga faqat bot sizga bergan shaxsiy havola orqali kirish mumkin. Uni olish uchun botda «🔗 Havolam» tugmasini bosing.",
  menu_ready: "⬇️ Menyu tugmalari pastda: havolangiz, reyting va doʻstlaringiz.",
  kb_link: "🔗 Havolam",
  kb_top: "🏅 Reyting",
  kb_friends: "👥 Doʻstlarim",
  kb_lang: "🌐 Til",
  kb_help: "ℹ️ Yordam",
  btn_check: "✅ Obuna boʻldim",
  btn_get_link: "🔗 Taklif havolamni olish",
  btn_share: "📨 Doʻstlarni taklif qilish",
  btn_prize: "🔓 Yopiq kanalga kirish",
};

export type TextKey = keyof typeof uz;
export type Texts = Record<TextKey, string>;

const ru: Texts = {
  no_contest: "Сейчас нет активного конкурса. Загляните позже.",
  gate: "👋 Добро пожаловать в конкурс <b>{title}</b>!\n\nЧтобы участвовать, подпишитесь на каналы ниже и нажмите «{btn_check}»:",
  gate_missing: "⚠️ Вы ещё не подписаны на каналы, отмеченные ❌.",
  not_subscribed: "Вы ещё не подписаны на: {channels}",
  checking: "Проверяем подписки…",
  wait: "Подождите несколько секунд и попробуйте снова.",
  press_start: "Сначала отправьте /start.",
  intro:
    "✅ Подписка подтверждена!\n\nУчастие в конкурсе <b>{title}</b> бесплатное.\n\nБот даст вам личную пригласительную ссылку. Отправьте её друзьям: за каждого друга, который откроет бота по ссылке и подпишется на все каналы, вы получите +1 балл. Когда наберёте <b>{required}</b> баллов, бот автоматически пришлёт ссылку на закрытый канал.\n\nНажмите кнопку ниже, чтобы получить свою ссылку 👇",
  status:
    "🏆 <b>{title}</b>\n\n{bar}  <b>{count}/{required}</b>\nПригласите ещё <b>{left}</b>!\n\n🔗 Ваша личная ссылка:\n{link}\n\n<i>Друг засчитывается, когда откроет бота по вашей ссылке и подпишется на все каналы.</i>",
  status_qualified:
    "🎉 <b>{title}</b>\n\n{bar}  <b>{count}/{required}</b>\nУсловия выполнены! Нажмите кнопку ниже, чтобы вступить в закрытый канал.\n\n🔗 Ваша личная ссылка:\n{link}",
  qualified:
    "🎉 Поздравляем! Вы выполнили условия конкурса <b>{title}</b>.\n\nНажмите кнопку ниже и отправьте заявку в закрытый канал — она будет одобрена автоматически. Ссылка только для вас и работает один раз.",
  notice: "🎉 Поздравляем! Ваш друг <b>{name}</b> подписался на все каналы спонсоров и засчитан.\n{bar}  <b>{count}/{required}</b>",
  declined: "Ваша заявка отклонена: вы ещё не выполнили условия конкурса.\n\nОткройте {bot_link}, чтобы участвовать.",
  declined_sponsors:
    "Ваша заявка отклонена: вы отписались от каналов спонсоров.\n\nПодпишитесь снова и отправьте заявку ещё раз.",
  declined_not_yours:
    "Ваша заявка отклонена: эта ссылка принадлежит другому участнику. Каждый победитель получает свою ссылку.\n\nОткройте {bot_link}, чтобы участвовать.",
  share_text: "Участвуй в конкурсе по моей ссылке!",
  top_title: "🏅 <b>Самые активные участники</b>",
  top_empty: "Пока никто никого не пригласил. Будьте первым!",
  top_you: "Ваше место: <b>#{rank}</b> · друзей: {count}",
  friends_title: "👥 <b>Приглашённые вами друзья</b> ({total})",
  friends_empty: "Пока никого. Отправьте свою ссылку друзьям!",
  friends_legend: "✅ засчитан · ⏳ ещё не подписался на каналы",
  friends_more: "…и ещё {n}",
  lang_pick: "🌐 Выберите язык:",
  help:
    "ℹ️ <b>Как участвовать</b>\n\n1. Нажмите /start и подпишитесь на каналы спонсоров.\n2. Нажмите «Я подписался», затем «Получить мою ссылку».\n3. Отправьте ссылку друзьям. Друг засчитывается, когда откроет бота по ссылке и подпишется на каналы.\n4. Когда пригласите нужное число друзей, придёт личная ссылка в закрытый канал.\n\n<b>Команды</b>\n/start — конкурс\n/link — ваша ссылка и прогресс\n/top — рейтинг и ваше место\n/friends — приглашённые друзья\n/lang — сменить язык\n/help — эта справка",
  unknown: "Не понял эту команду. Нажмите /start, чтобы открыть конкурс, или /help для справки.",
  winner: "🏆 Поздравляем! Вы один из победителей конкурса <b>{title}</b> ({place}-е место). Скоро мы с вами свяжемся.",
  declined_use_own:
    "Ваша заявка отклонена: в закрытый канал можно войти только по личной ссылке, которую дал бот. Чтобы получить её, нажмите «🔗 Моя ссылка» в боте.",
  menu_ready: "⬇️ Кнопки меню внизу: ваша ссылка, рейтинг и друзья.",
  kb_link: "🔗 Моя ссылка",
  kb_top: "🏅 Рейтинг",
  kb_friends: "👥 Мои друзья",
  kb_lang: "🌐 Язык",
  kb_help: "ℹ️ Помощь",
  btn_check: "✅ Я подписался",
  btn_get_link: "🔗 Получить мою ссылку",
  btn_share: "📨 Пригласить друзей",
  btn_prize: "🔓 Войти в закрытый канал",
};

const en: Texts = {
  no_contest: "There is no active contest right now. Please check back later.",
  gate: "👋 Welcome to <b>{title}</b>!\n\nTo take part, subscribe to the channels below, then press «{btn_check}»:",
  gate_missing: "⚠️ Not subscribed yet to the channels marked ❌.",
  not_subscribed: "You are not subscribed yet to: {channels}",
  checking: "Checking your subscriptions…",
  wait: "Please wait a few seconds and try again.",
  press_start: "Please send /start first.",
  intro:
    "✅ Your subscriptions are confirmed!\n\nTaking part in <b>{title}</b> is free.\n\nThe bot gives you a personal invite link. Send it to your friends: for every friend who opens the bot with it and subscribes to all channels, you get +1 point. Once you have <b>{required}</b> points, the bot sends you the link to the private channel automatically.\n\nPress the button below to get your invite link 👇",
  status:
    "🏆 <b>{title}</b>\n\n{bar}  <b>{count}/{required}</b>\nInvite <b>{left}</b> more!\n\n🔗 Your personal link:\n{link}\n\n<i>A friend counts once they open the bot with your link and subscribe to all channels.</i>",
  status_qualified:
    "🎉 <b>{title}</b>\n\n{bar}  <b>{count}/{required}</b>\nYou have met the requirements! Press the button below to join the private channel.\n\n🔗 Your personal link:\n{link}",
  qualified:
    "🎉 Congratulations! You have met the requirements of <b>{title}</b>.\n\nPress the button below and request to join the private channel. Your request is approved automatically. The link is yours alone and works once.",
  notice: "🎉 Congratulations! Your friend <b>{name}</b> joined all sponsor channels and was counted.\n{bar}  <b>{count}/{required}</b>",
  declined:
    "Your request to join was declined: you have not met the contest requirements yet.\n\nOpen {bot_link} to take part.",
  declined_sponsors:
    "Your request to join was declined: you are no longer subscribed to all sponsor channels.\n\nSubscribe again, then request to join once more.",
  declined_not_yours:
    "Your request to join was declined: this link belongs to another participant. Every winner gets their own link.\n\nOpen {bot_link} to take part.",
  share_text: "Join the contest with my link!",
  top_title: "🏅 <b>Top inviters</b>",
  top_empty: "Nobody has invited anyone yet. Be the first!",
  top_you: "Your place: <b>#{rank}</b> · {count} friends",
  friends_title: "👥 <b>Friends you invited</b> ({total})",
  friends_empty: "Nobody yet. Send your link to your friends!",
  friends_legend: "✅ counted · ⏳ not subscribed to the channels yet",
  friends_more: "…and {n} more",
  lang_pick: "🌐 Choose your language:",
  help:
    "ℹ️ <b>How to take part</b>\n\n1. Press /start and subscribe to the sponsor channels.\n2. Press «I subscribed», then «Get my invite link».\n3. Send the link to friends. A friend counts once they open the bot with it and subscribe to the channels.\n4. When you have invited enough friends, you get a personal link to the private channel.\n\n<b>Commands</b>\n/start — the contest\n/link — your link and progress\n/top — leaderboard and your place\n/friends — friends you invited\n/lang — change language\n/help — this help",
  unknown: "I didn't understand that. Press /start to open the contest, or /help for help.",
  winner: "🏆 Congratulations! You are one of the winners of <b>{title}</b> (place {place}). We will contact you soon.",
  declined_use_own:
    "Your request to join was declined: the private channel can only be joined with the personal link the bot gave you. Press «🔗 My link» in the bot to get it.",
  menu_ready: "⬇️ Menu buttons are below: your link, the leaderboard and your friends.",
  kb_link: "🔗 My link",
  kb_top: "🏅 Leaderboard",
  kb_friends: "👥 My friends",
  kb_lang: "🌐 Language",
  kb_help: "ℹ️ Help",
  btn_check: "✅ I subscribed",
  btn_get_link: "🔗 Get my invite link",
  btn_share: "📨 Invite friends",
  btn_prize: "🔓 Open the private channel",
};

export const defaultTexts: Record<Locale, Texts> = { uz, ru, en };
export const TEXT_KEYS = Object.keys(uz) as TextKey[];

/** The contest's texts in one language: its overrides on top of the defaults. */
export function textsOf(contest: Contest | null, locale: Locale): Texts {
  const overrides = (contest?.texts as Record<string, Record<string, string>> | undefined)?.[locale] ?? {};
  return { ...defaultTexts[locale], ...overrides };
}

export function render(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in vars ? escapeHtml(String(vars[key])) : whole,
  );
}

/** "▰▰▰▱▱": at most ten segments, full when the requirement is met. */
export function progressBar(count: number, required: number): string {
  const width = Math.min(Math.max(required, 1), 10);
  const filled = required <= 0 ? width : Math.min(width, Math.floor((count / required) * width));
  return "▰".repeat(filled) + "▱".repeat(width - filled);
}

export interface View {
  text: string;
  markup: InlineKeyboardMarkup | ReplyKeyboardMarkup;
  /** Telegram file_id of a picture to show with the text, when the message is new. */
  photo?: string | null;
}

/** Messages that can carry the contest's banner picture. */
export const BANNER_MESSAGES = ["welcome", "intro", "progress"] as const;
export type BannerMessage = (typeof BANNER_MESSAGES)[number];

/** The banner's file_id if the contest shows it on this message. */
export const bannerFor = (contest: Contest, where: BannerMessage): string | null =>
  contest.banner_messages?.includes(where) ?? true ? contest.banner_file_id : null;

export const refLink = (botUsername: string, refCode: string) => `https://t.me/${botUsername}?start=${refCode}`;

const names = (sponsors: Sponsor[]) => sponsors.map((s) => s.title).join(", ");
export const sponsorNames = names;

/**
 * The "subscribe to these channels" message. `missing` marks channels the user is not in;
 * when it is given, every other channel is shown as done.
 */
export function gateView(a: ActiveContest, locale: Locale, missing?: Sponsor[]): View {
  const t = textsOf(a.contest, locale);
  const missingIds = new Set(missing?.map((s) => s.id));
  const lines = a.sponsors.map((s, i) => {
    const mark = missing === undefined ? "▫️" : missingIds.has(s.id) ? "❌" : "✅";
    return `${i + 1}. ${mark} ${escapeHtml(s.title)}`;
  });
  let text = render(t.gate, { title: a.contest.title, btn_check: t.btn_check });
  if (lines.length > 0) text += "\n\n" + lines.join("\n");
  if (missing && missing.length > 0) text += "\n\n" + render(t.gate_missing, { channels: names(missing) });
  const toJoin = missing ?? a.sponsors;
  return {
    text,
    photo: bannerFor(a.contest, "welcome"),
    markup: {
      inline_keyboard: [
        ...toJoin.map((s) => [{ text: `➕ ${s.title}`, url: s.join_url }]),
        [{ text: t.btn_check, callback_data: "check" }],
      ],
    },
  };
}

/**
 * Shown once the user has joined every sponsor channel: the contest's introduction and
 * rules, with one button that sends the personal link (the same card as /link).
 */
export function introView(a: ActiveContest, locale: Locale): View {
  const t = textsOf(a.contest, locale);
  return {
    text: render(t.intro, { title: a.contest.title, required: a.contest.required_invites }),
    photo: bannerFor(a.contest, "intro"),
    markup: { inline_keyboard: [[{ text: t.btn_get_link, callback_data: "link" }]] },
  };
}

export type MenuAction = "link" | "top" | "friends" | "lang" | "help";
const MENU: [MenuAction, TextKey][] = [
  ["link", "kb_link"],
  ["top", "kb_top"],
  ["friends", "kb_friends"],
  ["lang", "kb_lang"],
  ["help", "kb_help"],
];

/** The menu shown above the message field, in place of the keyboard, until the user hides it. */
export function menuKeyboard(contest: Contest | null, locale: Locale): ReplyKeyboardMarkup {
  const t = textsOf(contest, locale);
  return {
    keyboard: [[{ text: t.kb_link }, { text: t.kb_top }], [{ text: t.kb_friends }, { text: t.kb_lang }, { text: t.kb_help }]],
    resize_keyboard: true,
    is_persistent: true,
  };
}

/** Which menu button a text is, in any language (a user may switch language with the old keyboard still up). */
export function menuAction(contest: Contest | null, text: string): MenuAction | null {
  const want = text.trim();
  for (const l of LOCALES) {
    const t = textsOf(contest, l);
    for (const [action, key] of MENU) if (t[key] === want) return action;
  }
  return null;
}

/**
 * The "your link and progress" card shown after verification. Inline buttons are kept to
 * the one that matters (invite friends), plus the prize button once qualified; everything
 * else is in the bot's command menu.
 */
export function statusView(a: ActiveContest, p: Participant, botUsername: string, locale: Locale): View {
  const t = textsOf(a.contest, locale);
  const link = refLink(botUsername, p.ref_code);
  const required = a.contest.required_invites;
  const qualified = p.qualified_at !== null && p.disqualified_at === null;
  const text = render(qualified ? t.status_qualified : t.status, {
    title: a.contest.title,
    link,
    count: p.invite_count,
    required,
    left: Math.max(required - p.invite_count, 0),
    bar: progressBar(p.invite_count, required),
  });
  const share = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(t.share_text)}`;
  const rows: InlineKeyboardButton[][] = [[{ text: t.btn_share, url: share }]];
  // Only the participant's own link: the bot approves a join request through it from them alone.
  if (qualified && p.prize_invite_link && !p.prize_link_used_at) {
    rows.unshift([{ text: t.btn_prize, url: p.prize_invite_link }]);
  }
  return { text, markup: { inline_keyboard: rows }, photo: bannerFor(a.contest, "progress") };
}

export interface LeaderRow {
  first_name: string | null;
  username: string | null;
  invite_count: number;
}

const MEDALS = ["🥇", "🥈", "🥉"];

/** Shows first names only (no usernames): the list is visible to every participant. */
export const publicName = (r: { first_name: string | null }) =>
  escapeHtml(truncate((r.first_name ?? "").trim() || "—", 18));

export function leaderboardView(
  a: ActiveContest,
  locale: Locale,
  top: LeaderRow[],
  me: { rank: number; count: number } | null,
): View {
  const t = textsOf(a.contest, locale);
  const lines = top.map((r, i) => `${MEDALS[i] ?? `<b>${i + 1}.</b>`} ${publicName(r)} — <b>${r.invite_count}</b>`);
  let text = `${t.top_title}\n\n${lines.length > 0 ? lines.join("\n") : t.top_empty}`;
  if (me) text += "\n\n" + render(t.top_you, { rank: me.rank, count: me.count });
  return { text, markup: { inline_keyboard: [] } };
}

export interface FriendRow {
  first_name: string | null;
  verified_at: Date | null;
  disqualified_at: Date | null;
}

export function friendsView(a: ActiveContest, locale: Locale, friends: FriendRow[], total: number): View {
  const t = textsOf(a.contest, locale);
  let text = render(t.friends_title, { total });
  if (friends.length === 0) {
    text += "\n\n" + t.friends_empty;
  } else {
    const lines = friends.map((f) => `${f.disqualified_at ? "🚫" : f.verified_at ? "✅" : "⏳"} ${publicName(f)}`);
    text += "\n\n" + lines.join("\n");
    if (total > friends.length) text += "\n" + render(t.friends_more, { n: total - friends.length });
    text += "\n\n<i>" + t.friends_legend + "</i>";
  }
  return { text, markup: { inline_keyboard: [] } };
}

export function languageView(contest: Contest | null, locale: Locale): View {
  const t = textsOf(contest, locale);
  return {
    text: t.lang_pick,
    markup: {
      inline_keyboard: LOCALES.map((l) => [
        { text: (l === locale ? "• " : "") + LOCALE_NAMES[l], callback_data: `lang:${l}` },
      ]),
    },
  };
}

/** The durable "you qualified" message, with the participant's own prize link. */
export function qualifiedView(
  contest: Contest,
  locale: Locale,
  prizeLink: string | null,
): { text: string; markup?: InlineKeyboardMarkup } {
  const t = textsOf(contest, locale);
  return {
    text: render(t.qualified, { title: contest.title, required: contest.required_invites }),
    markup: prizeLink ? { inline_keyboard: [[{ text: t.btn_prize, url: prizeLink }]] } : undefined,
  };
}
