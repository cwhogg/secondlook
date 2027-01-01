/**
 * Writes an interview up as one history, in the patient's own first person,
 * and as the values the existing intake keys hold.
 *
 * Why a written history: the analysis reads `chiefComplaint.description`.
 * It accepts a list of confirmed findings but discards it before the run, and
 * triage and the specialists never read one. So an answer only counts if it
 * is in the text. (Making confirmed findings work is a noted future fix; it
 * changes what the specialists see and needs a benchmark run.)
 *
 * Pure functions: no storage, no network.
 */
import type { InterviewAnswer, InterviewDocument, InterviewQuestion, OpeningAnswers } from './types';

/** Longest history the intake accepts (the same limit as lib/intake/hero-story.ts). */
export const HISTORY_MAX = 100_000;

/** The history step's "how much is this affecting your daily life" scale is 1-10. */
const AFFECT_TO_SEVERITY = [3, 5, 7, 9];
const ONSET_WORDS: Record<string, string> = {
  'less-1-month': 'less than a month ago',
  '1-3-months': 'one to three months ago',
  '3-6-months': 'three to six months ago',
  '6-12-months': 'six to twelve months ago',
  '1-2-years': 'one to two years ago',
  'more-2-years': 'more than two years ago',
};

const sentence = (s: string) => {
  const t = s.trim();
  if (!t) return '';
  return /[.!?…]$/.test(t) ? t : `${t}.`;
};

/** One answered question as a line of the history, or null when it adds nothing. */
export function answerLine(q: InterviewQuestion, a: InterviewAnswer): string | null {
  const extra = (a.text || '').trim();
  if (a.value === 'yes' || a.value === 'no') {
    const statement = a.value === 'yes' ? q.ifYes : q.ifNo;
    const base = statement?.trim() ? sentence(statement) : `Asked "${q.text.trim()}", I answered ${a.value}.`;
    return extra ? `${base} ${sentence(extra)}` : base;
  }
  if (a.value === 'choice' && a.choice) {
    const base = `Asked "${q.text.trim()}", I answered: ${a.choice.trim()}.`;
    return extra ? `${base} ${sentence(extra)}` : base;
  }
  if (a.value === 'text' && extra) return `Asked "${q.text.trim()}", I answered: ${sentence(extra)}`;
  // "Not sure" with nothing typed is recorded as unknown, not as a finding.
  if (a.value === 'unsure' && extra) return `Asked "${q.text.trim()}", I was not sure. ${sentence(extra)}`;
  return null;
}

export interface CompiledInterview {
  /** The history, for step2Data.primaryConcern. */
  history: string;
  /** step2Data.mainSymptomStart ("" when not answered). */
  onset: string;
  /** step2Data.severity, 1-10. */
  severity: number;
  /** Questions answered "not sure", for the "still unknown" list. */
  unknown: string[];
  /** True when the history had to be cut to fit. */
  truncated: boolean;
}

export function compileInterview(input: {
  opening: string;
  openingAnswers: OpeningAnswers;
  questions: InterviewQuestion[];
  answers: InterviewAnswer[];
  documents: InterviewDocument[];
}): CompiledInterview {
  const { opening, openingAnswers: o, questions, answers, documents } = input;
  const parts: string[] = [];
  if (opening.trim()) parts.push(opening.trim());

  const basics: string[] = [];
  if (o.onset && ONSET_WORDS[o.onset]) basics.push(`This began ${ONSET_WORDS[o.onset]}.`);
  // How much it affects daily life travels as the severity number, not as a
  // sentence: written out, the reader turns it into a finding of its own.
  if (o.tailored?.answer?.trim()) basics.push(`Asked "${o.tailored.question.trim()}", I answered: ${sentence(o.tailored.answer)}`);
  if (basics.length) parts.push(basics.join(' '));

  // The last answer to a question wins (the visitor may go back and change one).
  // Answers to questions that were never asked are ignored.
  const latest = new Map<string, InterviewAnswer>();
  for (const a of answers) latest.set(a.qid, a);

  const lines: string[] = [];
  const unknown: string[] = [];
  const bare: string[] = [];
  for (const q of questions) {
    const a = latest.get(q.id);
    if (!a) continue;
    const line = answerLine(q, a);
    if (line) lines.push(`- ${line}`);
    if (a.value === 'unsure') {
      unknown.push(q.text.trim());
      // Already in the history as its own line when the visitor typed something.
      if (!line) bare.push(q.text.trim());
    }
  }
  if (lines.length) parts.push(`More details, given in answer to questions:\n${lines.join('\n')}`);
  if (bare.length) parts.push(`I am not sure about: ${bare.join(' ')}`);

  for (const d of documents) {
    if (d.text?.trim()) parts.push(`--- From uploaded document: ${d.name} ---\n\n${d.text.trim()}`);
  }

  const full = parts.join('\n\n');
  const history = full.slice(0, HISTORY_MAX);
  return {
    history,
    onset: o.onset && ONSET_WORDS[o.onset] ? o.onset : '',
    severity: typeof o.affect === 'number' && AFFECT_TO_SEVERITY[o.affect] ? AFFECT_TO_SEVERITY[o.affect] : 5,
    unknown,
    truncated: full.length > HISTORY_MAX,
  };
}

/**
 * The values to store under the intake's own keys so that /analysis runs
 * unchanged. `step3Data.labResults` takes lab values read from documents as
 * they are. Consent (`step6Data`) is written separately, when it is given.
 */
export function intakeKeys(input: {
  compiled: CompiledInterview;
  openingAnswers: OpeningAnswers;
  documents: InterviewDocument[];
}): Record<'step1Data' | 'step2Data' | 'step3Data' | 'step5Data', unknown> {
  const { compiled, openingAnswers: o, documents } = input;
  return {
    step1Data: { age: o.age ?? '', ageUnit: o.ageUnit ?? 'years', biologicalSex: o.sex ?? '' },
    step2Data: { primaryConcern: compiled.history, mainSymptomStart: compiled.onset, severity: compiled.severity },
    step3Data: { labResults: documents.flatMap((d) => d.labs ?? []), photos: [], documents: [] },
    step5Data: { clarifications: '' },
  };
}
