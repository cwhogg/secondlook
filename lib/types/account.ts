/** Accounts: one person, email + password. See lib/accounts/. */

/** The intake answers as the browser holds them, saved so a sign-in on another device restores them. */
export interface SavedIntake {
  step1Data?: unknown;
  step2Data?: unknown;
  step3Data?: unknown;
  step5Data?: unknown;
  savedAt: string; // ISO
}

export interface AccountRecord {
  id: string;
  email: string; // as typed, trimmed
  passwordHash: string;
  /** Raised on password reset; sessions made under an older value stop working. */
  sessionVersion?: number;
  createdAt: string; // ISO
  lastSeenAt: string; // ISO — sign-in or signed-in visit; drives the 12-month inactivity rule
  /** Version of the consent + policy text the person agreed to at sign-up. */
  consentVersion: string;
  /** When they confirmed they are an adult and the account is their own. */
  adultConfirmedAt: string;
  /** Saved analyses, newest first. Each id is a pr:<id> run kept for the life of the account. */
  runIds: string[];
  intake?: SavedIntake;
  /** Calendar days (UTC, YYYY-MM-DD) with a signed-in visit; newest last, capped. Used for retention. */
  activeDays: string[];
  /** Set when the "your account will be deleted" notice was emailed. Cleared on next visit. */
  inactivityWarnedAt?: string;
  /**
   * How many times the analysis has been run again from "Update my analysis"
   * (at most UPDATE_LIMIT, lib/assistant/followup.ts). Counted when the new
   * report is saved to the account, not when the button is pressed.
   */
  updatesUsed?: number;
  /** Set when "Update my analysis" hands the fuller history back; the next report saved within two days counts as that update. */
  pendingUpdate?: { fromRunId: string; at: string };
}

/** What the browser is told about the signed-in person. Never includes the password hash. */
export interface AccountView {
  email: string;
  createdAt: string;
  runs: AccountRunSummary[];
  intake?: SavedIntake;
}

export interface AccountRunSummary {
  id: string;
  createdAt: string;
  top1Diagnosis: string | null;
  refined: boolean;
  /** The integrative-perspective report made from this run, if there is one. */
  integrativeId?: string;
}

/** Counted per day for the admin funnel. No identity attached. */
export type AccountStat =
  | 'card_shown' // reached the waiting screen without a login (the save card used to show there)
  | 'gate_shown' // "your result is ready" shown to someone not signed in
  | 'skipped' // chose "see result without saving"
  | 'signup'
  | 'signup_after_result' // sign-up made from a results page, after skipping
  | 'signin'
  | 'return_visit' // signed-in visit on a later day than the previous one
  | 'report_reopened' // a saved report opened from the account page
  | 'reset_requested'
  | 'account_deleted'
  | 'export'
  // assistant
  | 'assistant_question'
  | 'assistant_ask_about' // a question that started from an "Ask about this" button
  | 'assistant_statements_kept'
  | 'assistant_statements_removed'
  | 'assistant_not_established' // answers that contained a "not established" statement
  | 'assistant_thumbs_up'
  | 'assistant_thumbs_down'
  | 'assistant_addition' // new information saved
  | 'assistant_checklist_tick'
  | 'analysis_update' // "Update my analysis" started
  | 'analysis_update_done' // the report of an updated analysis was saved
  | 'more_questions_round' // a set of further questions was prepared
  | 'more_questions_answer' // one further question answered
  | 'home_view'; // the Home page opened by someone signed in

export const ACCOUNT_STATS: AccountStat[] = [
  'card_shown', 'gate_shown', 'skipped', 'signup', 'signup_after_result', 'signin',
  'return_visit', 'report_reopened', 'reset_requested', 'account_deleted', 'export',
  'assistant_question', 'assistant_ask_about', 'assistant_statements_kept', 'assistant_statements_removed',
  'assistant_not_established', 'assistant_thumbs_up', 'assistant_thumbs_down', 'assistant_addition',
  'assistant_checklist_tick', 'analysis_update', 'analysis_update_done', 'more_questions_round', 'more_questions_answer', 'home_view',
];

/** One entry in an account's timeline (admin view). */
export interface AccountEvent {
  at: string; // ISO
  type: AccountStat | 'run_saved' | 'password_reset' | 'signout';
  detail?: string;
}
