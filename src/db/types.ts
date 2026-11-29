export interface Contest {
  id: number;
  title: string;
  status: "draft" | "active" | "finished";
  required_invites: number;
  prize_chat_id: number | null;
  prize_chat_title: string | null;
  prize_invite_link: string | null;
  texts: Record<string, Record<string, string>>;
  banner_file_id: string | null;
  /** Which messages show the banner: values of BANNER_MESSAGES. */
  banner_messages: string[];
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
}

export interface Sponsor {
  id: number;
  contest_id: number;
  chat_id: number;
  title: string;
  join_url: string;
  position: number;
  health: "ok" | "bot_not_admin";
}

export interface Participant {
  id: number;
  contest_id: number;
  user_id: number;
  ref_code: string;
  referred_by: number | null;
  verified_at: Date | null;
  invite_count: number;
  qualified_at: Date | null;
  prize_joined_at: Date | null;
  disqualified_at: Date | null;
  prize_invite_link: string | null;
  prize_link_used_at: Date | null;
  created_at: Date;
}

/** A participant row plus the language fields of its user. */
export interface ParticipantWithUser extends Participant {
  locale: string | null;
  lang: string | null;
}

export interface OutboxRow {
  id: number;
  chat_id: number;
  priority: number;
  /** `photo`: a file_id; the text becomes its caption when it fits. */
  payload: { text: string; markup?: unknown; photo?: string | null; prize_for?: number; prize_button?: string };
  attempts: number;
}

export interface JoinRequestRow {
  id: number;
  chat_id: number;
  user_id: number;
  user_chat_id: number;
  invite_link: string | null;
  attempts: number;
}
