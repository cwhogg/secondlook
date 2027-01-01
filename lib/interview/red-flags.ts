/**
 * Urgent signs said during the interview. An interview hears them minutes
 * before a report could, so a match shows urgent-care advice at once.
 *
 * Everything here is fixed: the categories, the words that trigger them and
 * the advice shown. No model writes or chooses the advice. A specialist may
 * tag a question with a category (a "yes" to it is then a red flag); free
 * text is matched against the patterns below.
 *
 * Deliberately over-inclusive: "I had chest pain years ago" also matches.
 * The advice is worded as "if ...", and the interview carries on afterwards.
 */
import type { RedFlagCategory } from './types';

export const RED_FLAG_ADVICE: Record<RedFlagCategory, { title: string; body: string }> = {
  breathing_swallowing: {
    title: 'This can become urgent',
    body: 'Trouble breathing or swallowing can get worse quickly. If you cannot swallow, or you feel short of breath, call your local emergency number or go to an emergency department now.',
  },
  chest_pain: {
    title: 'Chest pain can be an emergency',
    body: 'Chest pain or pressure, especially with breathlessness, sweating, or pain spreading to an arm or the jaw, needs emergency care now. Call your local emergency number.',
  },
  stroke: {
    title: 'These can be signs of a stroke',
    body: 'Sudden weakness or numbness on one side, a drooping face, or sudden trouble speaking or seeing needs emergency care now. Call your local emergency number.',
  },
  bleeding: {
    title: 'This needs urgent care today',
    body: 'Vomiting blood, black or bloody stools, or bleeding that will not stop needs urgent care today. Go to an emergency department.',
  },
  self_harm: {
    title: 'Please reach out now',
    body: 'If you are thinking about harming yourself, you do not have to face it alone. Call your local emergency number or a crisis line now. In the United States you can call or text 988.',
  },
  severe_other: {
    title: 'This needs urgent care today',
    body: 'Fainting, a seizure, or the worst headache of your life needs urgent care today. Call your local emergency number or go to an emergency department.',
  },
};

export const RED_FLAG_FOOTNOTE = 'You can carry on here afterwards. Your answers are saved.';

const PATTERNS: [RedFlagCategory, RegExp][] = [
  ['breathing_swallowing', /\b(can(?:no|['’]?)t (?:breathe|swallow)|short(?:ness)? of breath|trouble (?:breathing|swallowing)|difficulty (?:breathing|swallowing)|hard to (?:breathe|swallow)|struggl\w+ to (?:breathe|swallow)|chok(?:e|ed|es|ing)|gasping)\b/i],
  ['chest_pain', /\b(chest (?:pain|pressure|tightness)|pain in (?:my|the) chest|crushing (?:pain|feeling))\b/i],
  ['stroke', /\b(face (?:is |was )?droop\w*|drooping face|sudden(?:ly)? (?:weak\w*|numb\w*|(?:could|can)(?:no|['’]?)t (?:speak|talk|see))|slurred speech|one side of (?:my|the) body)\b/i],
  ['bleeding', /\b(vomit\w* blood|throwing up blood|cough\w* (?:up )?blood|black (?:stool|stools|poo|tarry)|blood in (?:my|the) (?:stool|stools|vomit)|bleeding (?:that )?(?:won['’]?t|will not|doesn['’]?t) stop)\b/i],
  ['self_harm', /\b(kill(?:ing)? myself|suicid\w*|end(?:ing)? my life|harm(?:ing)? myself|don['’]?t want to (?:live|be alive))\b/i],
  ['severe_other', /\b(faint(?:ed|ing|s)?|passed out|black(?:ed)? out|seizure|convulsion|worst headache)\b/i],
];

/** Red-flag categories found in something the visitor typed. */
export function redFlagsInText(text: string): RedFlagCategory[] {
  if (!text) return [];
  const found: RedFlagCategory[] = [];
  for (const [category, pattern] of PATTERNS) if (pattern.test(text) && !found.includes(category)) found.push(category);
  return found;
}

/**
 * The urgent-care message to show after an answer, or null. A category is
 * shown once per interview: `alreadyShown` lists those seen.
 */
export function redFlagForAnswer(
  question: { redFlag?: RedFlagCategory | null } | null,
  answer: { value: string; text?: string },
  alreadyShown: RedFlagCategory[] = [],
): RedFlagCategory | null {
  const candidates: RedFlagCategory[] = [];
  if (question?.redFlag && answer.value === 'yes') candidates.push(question.redFlag);
  for (const c of redFlagsInText(answer.text || '')) if (!candidates.includes(c)) candidates.push(c);
  return candidates.find((c) => !alreadyShown.includes(c)) ?? null;
}

export function isRedFlagCategory(value: unknown): value is RedFlagCategory {
  return typeof value === 'string' && value in RED_FLAG_ADVICE;
}
