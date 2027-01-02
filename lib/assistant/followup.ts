/**
 * "Answer more questions": after the report, the AI specialists can go on
 * asking. Each answer is added to the person's record. Nothing here changes
 * a ranking: the answers reach the analysis only when the person asks for it
 * to be updated, and that can be done UPDATE_LIMIT times per account (owner,
 * 2027-01-01).
 *
 * Pure: no storage, no network. The page, the routes and the tests share it.
 */
import { answerLine } from '../interview/compile.ts';
import { aiSpecialistName, specialistLabel } from '../interview/labels.ts';
import type { InterviewAnswer, InterviewQuestion, PublicRound } from '../interview/types';
import type { Addition, FollowupRound } from '../types/assistant';

/** Questions kept per set. */
export const FOLLOWUP_QUESTIONS = 5;
/** Sets of further questions one report can have. */
export const MAX_FOLLOWUP_ROUNDS = 30;
/** How many times one account can have its analysis run again from "Update my analysis". */
export const UPDATE_LIMIT = 5;
/** A report saved this long after "Update my analysis" was pressed still counts as that update. */
export const PENDING_UPDATE_MS = 48 * 60 * 60 * 1000;

/**
 * The interview before the report used rounds 1 to 3. Further questions
 * continue the count, so the specialists are told a true round number.
 */
export const followupRoundNumber = (n: number) => 3 + n;

/** The last answer to each question of a set (an answer can be changed). */
function latest(round: FollowupRound): Map<string, InterviewAnswer> {
  const map = new Map<string, InterviewAnswer>();
  for (const a of round.answers) map.set(a.qid, a);
  return map;
}

/** The questions of a set that have not been answered yet. */
export function unanswered(round: FollowupRound): InterviewQuestion[] {
  const given = latest(round);
  return round.asked.filter((q) => !given.has(q.id));
}

/** The most recent set that still has a question waiting, if any: it is finished before a new one is written. */
export function openRound(followups: FollowupRound[] = []): FollowupRound | undefined {
  const last = followups[followups.length - 1];
  return last && unanswered(last).length > 0 ? last : undefined;
}

/**
 * True when asking the AI specialists again would be asking about the same
 * record: the last set came back empty and nothing has been added since.
 */
export function nothingNewSince(followups: FollowupRound[] = [], additions: Addition[] = []): boolean {
  const last = followups[followups.length - 1];
  if (!last || last.asked.length > 0) return false;
  return !additions.some((a) => a.at > last.at);
}

export interface AnsweredQuestion {
  qid: string;
  by: string;
  question: string;
  /** The answer as the person gave it: "Yes", "No", "Not sure", the option chosen, and anything typed. */
  answer: string;
  /** The answer as a first-person line of the history, or null when it adds nothing ("not sure", nothing typed). */
  line: string | null;
  at: string;
}

/** Every further question answered so far, oldest first. */
export function answeredQuestions(followups: FollowupRound[] = []): AnsweredQuestion[] {
  const out: AnsweredQuestion[] = [];
  for (const round of followups) {
    const given = latest(round);
    for (const q of round.asked) {
      const a = given.get(q.id);
      if (!a) continue;
      const said = a.value === 'choice' ? a.choice : a.value === 'text' ? '' : a.value === 'unsure' ? 'Not sure' : a.value === 'yes' ? 'Yes' : 'No';
      out.push({
        qid: q.id,
        by: q.by,
        question: q.text,
        answer: [said, a.text?.trim()].filter(Boolean).join('. '),
        line: answerLine(q, a),
        at: a.at,
      });
    }
  }
  return out;
}

/**
 * The answers written up for the history, one block per day, leaving out any
 * line the history already holds (an update that was started but not run).
 */
export function followupHistory(followups: FollowupRound[] = [], base = ''): string {
  const byDay = new Map<string, string[]>();
  for (const a of answeredQuestions(followups)) {
    if (!a.line || base.includes(a.line)) continue;
    const day = a.at.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), `- ${a.line}`]);
  }
  return [...byDay.entries()].map(([day, lines]) => `More details, given in answer to questions on ${day}:\n${lines.join('\n')}`).join('\n\n');
}

/** What the browser is told about one set. What a question is aimed at stays in the record. */
export function publicFollowup(round: FollowupRound): PublicRound & { n: number; answered: string[] } {
  return {
    n: round.n,
    round: followupRoundNumber(round.n),
    questions: round.asked.map(({ separates: _separates, aim: _aim, target: _target, rare: _rare, topic: _topic, ...q }) => q),
    specialists: round.specialists.map((s) => ({
      by: s.by,
      label: specialistLabel(s.by),
      focus: s.focus,
      questionCount: round.asked.filter((q) => q.by === s.by).length,
      enough: s.enough,
      failed: s.failed,
      leading: s.failed ? undefined : s.leading,
    })),
    wants: [],
    moreRounds: true,
    answered: [...latest(round).keys()],
  };
}

export interface FollowupCase {
  age: string;
  sex: string;
  /** The history the report was made from. */
  history: string;
  labs: { testName: string; value: string; unit?: string }[];
  /** The report's ranked list, first to last. */
  ranking: { name: string; score: number }[];
  /** What the report said was missing. */
  gaps: string[];
  additions: Addition[];
  followups: FollowupRound[];
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Everything known about the case, laid out for an AI specialist who is about to ask more. */
export function followupCaseText(c: FollowupCase): string {
  const lines: string[] = ['PATIENT', `Age: ${c.age || 'not given'}. Sex at birth: ${c.sex || 'not given'}.`];
  lines.push('', 'THE PATIENT’S HISTORY (their own words, with their answers to earlier questions)', `"""${clip(c.history.trim() || '(nothing written)', 40_000)}"""`);
  if (c.labs.length) {
    lines.push('', 'LAB VALUES THE PATIENT PROVIDED');
    for (const l of c.labs.slice(0, 80)) lines.push(`  ${l.testName}: ${l.value}${l.unit ? ` ${l.unit}` : ''}`);
  }
  if (c.ranking.length) {
    lines.push(
      '',
      'A REPORT HAS ALREADY BEEN MADE FROM THIS HISTORY. IT RANKED THESE CONDITIONS, FIRST TO LAST (the figure is how well the diagnostic criteria are met, out of 100; it is not a probability)',
    );
    c.ranking.slice(0, 10).forEach((d, i) => lines.push(`${i + 1}. ${d.name} (${Math.round(d.score)})`));
    lines.push('Questions whose answers would move conditions up or down this list, or bring in one that is missing from it, are the most useful now.');
  }
  if (c.gaps.length) {
    lines.push('', 'WHAT THE REPORT SAID WAS MISSING');
    for (const g of c.gaps.slice(0, 12)) lines.push(`- ${g}`);
  }
  if (c.additions.length) {
    lines.push('', 'ADDED BY THE PATIENT SINCE THE REPORT');
    for (const a of c.additions) lines.push(`- ${a.at.slice(0, 10)}${a.sourceName ? ` (${a.sourceName})` : ''}: ${clip(a.text.trim(), 4000)}`);
  }
  const answered = answeredQuestions(c.followups);
  if (answered.length) {
    lines.push('', 'QUESTIONS ASKED SINCE THE REPORT, AND THE ANSWERS (do not repeat)');
    for (const a of answered) lines.push(`- (${aiSpecialistName(a.by)}) ${a.question} -> ${a.answer}`);
  }
  const waiting = c.followups.flatMap(unanswered);
  if (waiting.length) {
    lines.push('', 'ASKED BUT NOT ANSWERED (do not repeat)');
    for (const q of waiting) lines.push(`- ${q.text}`);
  }
  return lines.join('\n');
}

/** Whether a report saved now is the one "Update my analysis" was pressed for. */
export function countsAsUpdate(pending: { fromRunId: string; at: string } | undefined, runId: string, runCreatedAt: string | undefined, now = Date.now()): boolean {
  if (!pending || pending.fromRunId === runId) return false;
  const pressed = Date.parse(pending.at);
  if (!Number.isFinite(pressed) || now - pressed > PENDING_UPDATE_MS) return false;
  // A report made before the button was pressed (an older one being saved late) is not the update.
  if (runCreatedAt && Date.parse(runCreatedAt) < pressed) return false;
  return true;
}
