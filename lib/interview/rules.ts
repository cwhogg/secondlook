/**
 * The fixed rules of an interview: how many questions a round holds, when
 * the interview stops, and which proposed questions are kept when the
 * selector model is unavailable or returns something unusable.
 */
import type { InterviewQuestion, SpecialistTurn } from './types';

export const MAX_ROUNDS = 2;
export const QUESTIONS_PER_ROUND = 5;

/** Letters and digits only, so the same question worded twice compares equal. */
export function questionKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Whether another round should follow the one just answered. It stops after
 * MAX_ROUNDS, when nothing new was proposed, or when most of the specialists
 * that replied say more questions would not change their view.
 */
export function anotherRound(round: number, turns: SpecialistTurn[]): boolean {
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
