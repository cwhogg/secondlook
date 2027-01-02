/** The post-report assistant: conversations about one saved report. See lib/assistant/. */
import type { InterviewAnswer, InterviewQuestion, Possibility } from '../interview/types';

/** A piece of the visitor's own record (what they entered, or what the report says). Ids look like "C12". */
export interface RecordItem {
  id: string;
  /** Short label shown beside a statement, e.g. "Your history" or "Report: recommended tests". */
  label: string;
  text: string;
}

export type SourceKind = 'clinvar' | 'pubmed' | 'litvar' | 'medlineplus' | 'clinicaltrials' | 'fda' | 'knowledge-base';

/** One result of a lookup made for this question. Ids look like "S3". */
export interface SourceItem {
  id: string;
  kind: SourceKind;
  /** Where it came from, as shown to the visitor: "ClinVar", "PubMed", … */
  sourceName: string;
  title: string;
  url?: string;
  /** Publication, evaluation or last-update date as the source gives it. */
  date?: string;
  /** The text the answer may rely on (abstract, label section, classification…). */
  text: string;
}

export type StatementKind = 'case' | 'condition' | 'not-established' | 'general';

/**
 * One sentence or two of an answer.
 *  - case: about the visitor's own record; cites record items (C…).
 *  - condition: a fact about a condition, test or treatment; cites lookup results (S…).
 *  - not-established: something the question needs that no lookup returned.
 *  - general: framing with no factual claim (a pointer to their clinician, a caveat).
 */
export interface Statement {
  kind: StatementKind;
  text: string;
  cites: string[];
}

export interface RemovedStatement extends Statement {
  /** Which check removed it and why. */
  removedBy: 'code' | 'checker';
  reason: string;
}

export interface LookupLog {
  kind: SourceKind;
  query: string;
  results: number;
  error?: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  at: string; // ISO
  /**
   * Which conversation about the report this belongs to. Messages saved before
   * conversations were separate have none and form the first conversation
   * (lib/assistant/conversations.ts).
   */
  conversationId?: string;
  /** The question as typed (user), or omitted (assistant). */
  text?: string;
  /** What the question was asked about, when it came from an "Ask about this" button. */
  about?: string;
  statements?: Statement[];
  /** Record items and lookup results the kept statements cite. */
  recordItems?: RecordItem[];
  sources?: SourceItem[];
  /** Kept for measuring answer quality; never shown to the visitor. */
  removed?: RemovedStatement[];
  lookups?: LookupLog[];
  feedback?: 'up' | 'down';
  durationMs?: number;
  error?: string;
}

/** Something the visitor added after the report: a note, a document's text, or lab values. */
export interface Addition {
  id: string;
  at: string; // ISO
  kind: 'note' | 'document';
  /** File name for a document; omitted for a typed note. */
  sourceName?: string;
  text: string;
  /** True once it has been carried into a newer analysis. */
  usedInRunId?: string;
}

/** One conversation as it appears in the list: named by what it is about, or by its first question. */
export interface ConversationSummary {
  id: string;
  title: string;
  startedAt: string; // ISO
  updatedAt: string; // ISO
  questions: number;
}

/**
 * One set of further questions from the AI specialists, asked after the
 * report ("Answer more questions", lib/assistant/followup.ts). The answers
 * are part of the person's record; they reach a ranking only when the person
 * asks for the analysis to be updated.
 */
export interface FollowupRound {
  /** 1, 2, 3… for this report. */
  n: number;
  at: string; // ISO
  durationMs: number;
  /** What each AI specialist was looking at and considering. Its full reply is not kept. */
  specialists: { by: string; focus?: string; leading: Possibility[]; enough: boolean; failed?: boolean }[];
  /** The questions kept and shown, in order. */
  asked: InterviewQuestion[];
  answers: InterviewAnswer[];
}

/** Everything the assistant keeps for one account + one report. */
export interface AssistantCase {
  runId: string;
  messages: AssistantMessage[];
  additions: Addition[];
  /** Ticked next steps: key = stable id of the test / referral / action. */
  checklist: Record<string, { done: boolean; at: string }>;
  /** Further questions asked after the report, oldest first. Absent on cases saved before 2027-01. */
  followups?: FollowupRound[];
}

export type AskEvent =
  | { type: 'status'; text: string }
  | { type: 'answer'; message: AssistantMessage }
  | { type: 'error'; error: string };
