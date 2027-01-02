/**
 * The fixed rules of an interview: how many questions a round holds, when
 * the interview stops, and which proposed questions are kept when the
 * selector model is unavailable or returns something unusable.
 */
import type { InterviewQuestion, SpecialistTurn } from './types';

export const MAX_ROUNDS = 2;
export const QUESTIONS_PER_ROUND = 5;

/**
 * Two sets of question rules. An interview is given one at its start
 * (InterviewRecord.mode) and keeps it.
 *
 *   v1  two rounds of up to five questions; the selector model alone decides.
 *   v2  built after a test case in which the questions that point to a rare
 *       condition were proposed and never asked, and two pairs of questions
 *       asked the same thing (owner, 2027-01-01):
 *       - the same fact is never asked twice: checked here, in code;
 *       - each round keeps places for questions that can rule IN a rare condition;
 *       - from round 2 each AI specialist sees the whole panel's leading
 *         possibilities and asks rule-in and rule-out questions about them;
 *       - up to seven questions in rounds 1 and 2, and a third round of up to
 *         five only when the panel still needs it.
 */
export type QuestionMode = 'v1' | 'v2';
/** No interview has more rounds than this, under either set of rules. */
export const ROUND_CEILING = 3;
/** Places kept each round for rule-in questions about rare conditions (v2). */
export const RESERVED_RARE = 2;
/** The most questions the selector may call "the same fact" before its grouping is disregarded (v2). */
const MAX_GROUP = 5;
/** Places kept each round for questions about common conditions and the basic facts of the main symptoms (v2). */
export const RESERVED_COMMON = 2;
export const roundsFor = (mode: QuestionMode = 'v1'): number => (mode === 'v2' ? ROUND_CEILING : MAX_ROUNDS);
export const questionsFor = (mode: QuestionMode = 'v1', round = 1): number => (mode === 'v2' ? (round >= 3 ? 5 : 7) : QUESTIONS_PER_ROUND);
/** How many questions one AI specialist may propose in a turn. */
export const proposalsFor = (mode: QuestionMode = 'v1'): number => (mode === 'v2' ? 4 : 3);

/** Letters and digits only, so the same question worded twice compares equal. */
export function questionKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Whether another round should follow the one just answered. It stops after
 * MAX_ROUNDS, when nothing new was proposed, or when most of the specialists
 * that replied say more questions would not change their view.
 */
export function anotherRound(round: number, turns: SpecialistTurn[], mode: QuestionMode = 'v1'): boolean {
  // v2: the second round always runs, and so does the third, which decides for
  // itself whether it has anything left to ask (closingRoundNeeded).
  if (mode === 'v2') return round < ROUND_CEILING;
  if (round >= MAX_ROUNDS) return false;
  const replied = turns.filter((t) => !t.error);
  if (replied.length === 0) return false;
  const enough = replied.filter((t) => t.enough).length;
  return enough * 2 <= replied.length;
}

/**
 * Up to `max` questions from the specialists' proposals, in the order given
 * by `preferred` (ids from the selector) and then taking turns between
 * specialists, so one voice does not fill the round. Questions already asked,
 * and repeats within the proposals, are left out.
 */
export function pickQuestions(
  turns: SpecialistTurn[],
  alreadyAsked: InterviewQuestion[],
  preferred: string[] = [],
  max = QUESTIONS_PER_ROUND,
): InterviewQuestion[] {
  const seen = new Set(alreadyAsked.map((q) => questionKey(q.text)));
  const byId = new Map<string, InterviewQuestion>();
  for (const t of turns) for (const q of t.questions) byId.set(q.id, q);

  const picked: InterviewQuestion[] = [];
  const take = (q: InterviewQuestion | undefined) => {
    if (!q || picked.length >= max) return;
    const key = questionKey(q.text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    picked.push(q);
  };

  for (const id of preferred) take(byId.get(id));

  const queues = turns.filter((t) => !t.error).map((t) => [...t.questions]);
  while (picked.length < max && queues.some((q) => q.length > 0)) {
    for (const queue of queues) take(queue.shift());
  }
  return picked;
}

// ------------------------------------------------------------------ v2

const FILLER = new Set(
  'the and are you your have had has does did when what with that this from than then them they for not any how get got been can was were ever more most much many some make makes made feel feels felt while during after before about lately often sometimes usually happen happens change changes notice noticed there their into over only also just still being would could should which where who'.split(' '),
);
/** The meaningful words of a question, cut to their first five letters so "breath" and "breathing" match. */
function stems(text: string): Set<string> {
  return new Set(questionKey(text).split(' ').filter((w) => w.length > 2 && !FILLER.has(w)).map((w) => w.slice(0, 5)));
}

/** Whether two questions ask about the same fact, judged from their words alone: half or more of their meaningful words are shared. */
export function sameQuestion(a: string, b: string): boolean {
  if (questionKey(a) === questionKey(b)) return true;
  const x = stems(a);
  const y = stems(b);
  if (x.size === 0 || y.size === 0) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (x.size + y.size - shared) >= 0.5;
}

const sameFact = (a: InterviewQuestion, b: InterviewQuestion): boolean =>
  (!!a.topic && !!b.topic && questionKey(a.topic) === questionKey(b.topic)) || sameQuestion(a.text, b.text);

/** In the third round: whether the panel still has something to ask. */
export function closingRoundNeeded(turns: SpecialistTurn[]): boolean {
  const replied = turns.filter((t) => !t.error);
  if (replied.length === 0) return false;
  if (replied.some((t) => t.questions.some((q) => q.aim === 'confirm'))) return true;
  return replied.filter((t) => t.enough).length * 2 <= replied.length;
}

/**
 * The questions for a round under the v2 rules.
 *
 * `preferred` and `groups` come from the selector model: the ids it would ask,
 * in order, and the sets of ids it judged to ask about the same fact (an id of
 * the form "asked:<n>" stands for a question already asked). The model's
 * choice is then held to three rules in code:
 *   1. one question per fact: no two from one group, none that shares a topic
 *      or most of its words with a question already asked or already taken
 *      (a "confirm" question may revisit an asked fact, once);
 *   2. the first places go to rule-in questions about rare conditions, up to
 *      RESERVED_RARE, and the next to questions that are not about a rare
 *      condition, up to RESERVED_COMMON, when that many are proposed: a round
 *      of nothing but rare-disease questions leaves the basic facts unasked;
 *   3. never more than `max`.
 */
export function pickQuestionsV2(
  turns: SpecialistTurn[],
  alreadyAsked: InterviewQuestion[],
  preferred: string[] = [],
  groups: string[][] = [],
  max = 7,
): InterviewQuestion[] {
  const byId = new Map<string, InterviewQuestion>();
  for (const t of turns) for (const q of t.questions) byId.set(q.id, q);

  // The order to consider them in: the selector's, then taking turns between specialists.
  const order: InterviewQuestion[] = [];
  const add = (q: InterviewQuestion | undefined) => {
    if (q && !order.includes(q)) order.push(q);
  };
  for (const id of preferred) add(byId.get(id));
  const queues = turns.filter((t) => !t.error).map((t) => [...t.questions]);
  while (queues.some((q) => q.length > 0)) for (const queue of queues) add(queue.shift());

  // A group is a handful of wordings of one fact. A model that puts many
  // questions in one group has grouped by subject, not by fact; that group is
  // not believed, or one question would shut out a whole round.
  const groupOf = new Map<string, number>();
  const askedGroups = new Set<number>();
  groups.forEach((g, i) => {
    if (g.length > MAX_GROUP) return;
    for (const id of g) {
      if (id.startsWith('asked:')) askedGroups.add(i);
      else groupOf.set(id, i);
    }
  });

  const taken: InterviewQuestion[] = [];
  const usedGroups = new Set<number>();
  let confirms = 0;
  let trustGroups = true;
  const allowed = (q: InterviewQuestion): boolean => {
    const g = groupOf.get(q.id);
    if (trustGroups && g !== undefined && usedGroups.has(g)) return false;
    if (taken.some((t) => sameFact(q, t))) return false;
    const revisits = (g !== undefined && askedGroups.has(g)) || alreadyAsked.some((a) => sameFact(q, a));
    if (!revisits) return true;
    // Asking again is allowed once a round, to settle a contradiction or a "not sure", and never in the same words.
    return q.aim === 'confirm' && confirms === 0 && !alreadyAsked.some((a) => questionKey(a.text) === questionKey(q.text));
  };
  const take = (q: InterviewQuestion) => {
    if (taken.length >= max || taken.includes(q) || !allowed(q)) return;
    const g = groupOf.get(q.id);
    if (g !== undefined) usedGroups.add(g);
    if (q.aim === 'confirm') confirms++;
    taken.push(q);
  };

  const rareFirst = Math.min(RESERVED_RARE, max);
  for (const q of order) {
    if (taken.length >= rareFirst) break;
    if (q.rare === true && q.aim === 'rule_in') take(q);
  }
  const commonBy = Math.min(taken.length + RESERVED_COMMON, max);
  for (const q of order) {
    if (taken.length >= commonBy) break;
    if (q.rare !== true && q.aim !== 'confirm') take(q);
  }
  for (const q of order) take(q);
  // If the model's groups left places empty, fill them on the word and topic rule alone.
  if (taken.length < max) {
    trustGroups = false;
    for (const q of order) take(q);
  }
  // Asked in the selector's order, which was chosen so the conversation flows.
  return taken.sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/**
 * The documents the specialists asked for, without the same one named twice
 * in different words ("last month's urine test report" / "the report from
 * last month's urine test"). Two requests are the same when they share most
 * of their meaningful words.
 */
export function distinctWants(wants: string[], max = 2): string[] {
  const words = (s: string) => new Set(questionKey(s).split(' ').filter((w) => w.length > 3 && !STOP.has(w)));
  const kept: { text: string; set: Set<string> }[] = [];
  for (const text of wants.map((w) => w.trim()).filter(Boolean)) {
    const set = words(text);
    const same = kept.some((k) => {
      const shared = [...set].filter((w) => k.set.has(w)).length;
      return shared >= Math.ceil(Math.min(set.size, k.set.size) * 0.6) && shared > 0;
    });
    if (!same) kept.push({ text, set });
    if (kept.length >= max) break;
  }
  return kept.map((k) => k.text);
}
const STOP = new Set(['your', 'from', 'with', 'that', 'this', 'showing', 'report', 'result', 'results', 'full', 'most', 'recent', 'last', 'month', 'months', 'including', 'much', 'many', 'were', 'have', 'been', 'found', 'present']);

/**
 * The triage ranking exactly as the model gave it, made usable the same way
 * the triage step does it (lib/agents/triage-agent.ts): known names once
 * each, in the order given, then every name that was missing. Used to show
 * the panel as soon as the ranking exists, before the reference look-up that
 * follows it inside the triage step.
 */
export function repairRanking(raw: unknown, all: readonly string[]): string[] {
  const valid: string[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const s = String(entry).trim().toLowerCase().replace(/[\s_]+/g, '-');
    if (all.includes(s) && !valid.includes(s)) valid.push(s);
  }
  return [...valid, ...all.filter((s) => !valid.includes(s))];
}
