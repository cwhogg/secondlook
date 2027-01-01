/**
 * Types for the interview intake: the visitor writes a sentence or two, then
 * answers rounds of questions written by the five AI specialists on their
 * panel. Plain data only, safe to import from the browser.
 *
 * The interview sits in front of the analysis and never changes it: when it
 * ends, everything said is written up as one history (lib/interview/compile.ts)
 * and handed to the existing intake keys.
 */

/** One of SPECIALIST_TYPES in lib/agents/types.ts, kept as a string here so this file has no imports. */
export type SpecialistId = string;

/** A "yes" to a question carrying one of these shows fixed urgent-care advice (lib/interview/red-flags.ts). */
export type RedFlagCategory =
  | 'breathing_swallowing'
  | 'chest_pain'
  | 'stroke'
  | 'bleeding'
  | 'self_harm'
  | 'severe_other';

export interface InterviewQuestion {
  id: string;
  round: number;
  by: SpecialistId;
  /** The question, in plain words. */
  text: string;
  /** Why it is asked, in plain words, shown under the question. */
  why: string;
  kind: 'yes_no' | 'choice' | 'open';
  options?: string[];
  /** What a "yes" / "no" means, written in the patient's first person. These go into the history. */
  ifYes?: string;
  ifNo?: string;
  redFlag?: RedFlagCategory | null;
  /** What the answer would separate. For the record and the selector; never shown. */
  separates?: string;
  // The four below are set only under the "v2" question rules (lib/interview/rules.ts).
  // They are for the record and for choosing questions, and are never shown.
  /** rule_in: a yes makes the target much more likely. rule_out: an answer makes it unlikely. confirm: settles a contradiction or a "not sure". */
  aim?: 'rule_in' | 'rule_out' | 'narrow' | 'confirm';
  /** The one condition the question is mainly about. */
  target?: string;
  /** Whether that condition is rare or easily missed. */
  rare?: boolean;
  /** The single fact asked about, in a few plain words; two questions about one fact share it. */
  topic?: string;
}

export interface InterviewAnswer {
  qid: string;
  value: 'yes' | 'no' | 'unsure' | 'choice' | 'text';
  /** The option chosen, for a 'choice' question. */
  choice?: string;
  /** Anything the visitor typed as well, or instead. */
  text?: string;
  at: string;
}

/** A condition a specialist is considering, with its own rough likelihood (0-100). */
export interface Possibility {
  name: string;
  likelihood: number;
}

export interface SpecialistTurn {
  by: SpecialistId;
  durationMs: number;
  tokensUsed?: number;
  /** What this specialist is examining in this case, in a few plain words. */
  focus?: string;
  leading: Possibility[];
  /** Every question it proposed, before selection. */
  questions: InterviewQuestion[];
  wantsDocument?: string;
  /** True when it says more questions would not change its view. */
  enough: boolean;
  error?: string;
}

export interface PanelMember {
  type: SpecialistId;
  /** "Neurologist" */
  label: string;
  /** True for the two that review every case. */
  every: boolean;
  /** What this kind of specialist looks at, fixed text per specialty. */
  brief: string;
}

export type AgeUnit = 'years' | 'months' | 'weeks';

/** Answers to the instant opening questions. */
export interface OpeningAnswers {
  age?: string;
  ageUnit?: AgeUnit;
  sex?: 'male' | 'female' | 'other';
  /** One of the ids used by the history step's start-date choices, e.g. "3-6-months". */
  onset?: string;
  /** 0 a little · 1 some · 2 a lot · 3 cannot do normal things */
  affect?: number;
  /** The tailored question written from the opening words, and its answer. */
  tailored?: { question: string; answer: string };
}

export interface InterviewLab {
  testName: string;
  value: string;
  unit?: string;
  flag?: string;
  [key: string]: unknown;
}

export interface InterviewDocument {
  name: string;
  /** Text read from the document (letters, records, written histories). */
  text?: string;
  /** Lab values read from the document, in the shape the lab reader returns. */
  labs?: InterviewLab[];
  addedAt: string;
}

export interface InterviewRound {
  round: number;
  startedAt: string;
  durationMs: number;
  turns: SpecialistTurn[];
  /** The questions kept and shown, in order. */
  asked: InterviewQuestion[];
  answers: InterviewAnswer[];
}

export interface InterviewRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  ip: string | null;
  userAgent: string | null;
  sessionId?: string | null;
  /** The first, light agreement: pressing "Start my case". */
  agreement: { version: string; at: string };
  /** How the visitor came in. */
  door: 'story' | 'documents';
  /** Which question rules this interview runs under, fixed at the start. Absent means 'v1'. */
  mode?: 'v1' | 'v2';
  opening: string;
  openingAnswers: OpeningAnswers;
  documents: InterviewDocument[];
  panel: PanelMember[];
  /** Kept for the record; never sent to the browser. */
  firstRead?: { symptoms: { originalPhrase: string; medicalTerm: string }[]; excluded: string[]; bodySystems?: string[]; acuity?: string; durationMs: number };
  /** Reference-library conditions matching so far, as short lines per specialist. Never sent to the browser. */
  candidates?: Record<SpecialistId, string[]>;
  /** Set when the panel could not be chosen from the case and a default was used. */
  panelError?: string;
  rounds: InterviewRound[];
  /** Urgent-care messages shown, by category. */
  urgentShown: RedFlagCategory[];
  status: 'open' | 'finished';
  finishedAt?: string;
  /** The analysis this interview led to, once it has started. */
  requestId?: string;
}

/** What the browser is told about one specialist after a round. */
export interface PublicSpecialist {
  by: SpecialistId;
  label: string;
  focus?: string;
  questionCount: number;
  enough: boolean;
  failed?: boolean;
  /** Present only when showing possibilities is switched on. */
  leading?: Possibility[];
}

/** What the browser is told when a round is ready. */
export interface PublicRound {
  round: number;
  questions: Omit<InterviewQuestion, 'separates' | 'aim' | 'target' | 'rare' | 'topic'>[];
  specialists: PublicSpecialist[];
  /** Documents the specialists said would help most. */
  wants: string[];
  /** False when the interview should end after these questions. */
  moreRounds: boolean;
}
