/**
 * Display gate for the common-explanations track.
 *
 * The pipeline ranks rare and complex conditions. A separate head-to-head
 * review (lib/agents/common-explanations.ts) estimates, for the same case,
 * the chance that the main explanation is each common candidate, the panel's
 * first-ranked condition, another condition on the panel's list, or neither.
 * Those estimates are parts of one whole: they always add up to 100, so the
 * review can never say "83 common and 82 rare".
 *
 * Rule ("common leads"): a common block is shown only when "a common
 * condition" is the most likely of the three outcomes — ahead of the panel's
 * whole list AND ahead of "neither". There is no fixed numeric cutoff. A low
 * common chance cannot pass, because "neither" or the panel's list leads.
 *
 * Which conditions are listed: only those individually more likely than the
 * panel's first-ranked condition, most likely first, at most `maxShown`.
 * A candidate that names something already in the ranked list is not a
 * separate common explanation; its share counts toward the panel's list.
 */
import type { CommonExplanation, CommonExplanationsBlock, CommonReview, DiagnosisHypothesis } from '../types';

export const COMMON_GATE_MAX_SHOWN = 3;

const norm = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/** True when a common candidate names something already in the ranked list. */
function isAlreadyRanked(name: string, rankedNames: string[]): boolean {
  const n = norm(name);
  if (n.length < 5) return false;
  return rankedNames.some((r) => r.length >= 5 && (r === n || r.includes(n) || n.includes(r)));
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Rescale a reviewer's raw numbers so the parts add up to exactly 100.
 * Returns null when there is nothing to scale (all zero / not numbers).
 * Ratios are preserved; the gate only ever compares parts of this whole.
 */
export function normalizeCommonSplit<T extends { likelihood: number }>(raw: {
  candidates: T[];
  topRanked: unknown;
  otherRanked: unknown;
  neither: unknown;
}): { candidates: T[]; topRanked: number; otherRanked: number; neither: number } | null {
  const cands = raw.candidates.map((c) => num(c.likelihood));
  const top = num(raw.topRanked);
  const other = num(raw.otherRanked);
  const neither = num(raw.neither);
  const sum = cands.reduce((s, v) => s + v, 0) + top + other + neither;
  if (sum <= 0) return null;
  const scale = 100 / sum;
  const r1 = (v: number) => Math.round(v * scale * 10) / 10;
  return {
    candidates: raw.candidates.map((c, i) => ({ ...c, likelihood: r1(cands[i]) })),
    topRanked: r1(top),
    otherRanked: r1(other),
    neither: r1(neither),
  };
}

/** The three-way split the rule compares. Shares of duplicates of ranked conditions count as the panel's. */
export function commonSplit(
  review: Pick<CommonReview, 'candidates' | 'topRanked' | 'otherRanked' | 'neither'>,
  ranking: DiagnosisHypothesis[],
): { common: number; panel: number; neither: number; topRanked: number; separate: CommonExplanation[] } {
  const rankedNames = ranking.map((d) => norm(d.displayName || d.diagnosis || '')).filter(Boolean);
  const valid = (review.candidates || []).filter(
    (c) => c && typeof c.name === 'string' && c.name.trim().length > 0 && Number.isFinite(c.likelihood),
  );
  const separate = valid.filter((c) => !isAlreadyRanked(c.name, rankedNames));
  const duplicateShare = valid.filter((c) => isAlreadyRanked(c.name, rankedNames)).reduce((s, c) => s + num(c.likelihood), 0);
  const round = (v: number) => Math.round(v * 10) / 10;
  return {
    common: round(separate.reduce((s, c) => s + num(c.likelihood), 0)),
    panel: round(num(review.topRanked) + num(review.otherRanked) + duplicateShare),
    neither: round(num(review.neither)),
    topRanked: round(num(review.topRanked)),
    separate,
  };
}

/**
 * Apply the gate. Returns undefined when nothing qualifies — the visitor then
 * sees no common-explanations block at all.
 */
export function gateCommonExplanations(
  review: CommonReview | null | undefined,
  ranking: DiagnosisHypothesis[],
  maxShown: number = COMMON_GATE_MAX_SHOWN,
): CommonExplanationsBlock | undefined {
  if (!review || !Array.isArray(review.candidates) || review.candidates.length === 0) return undefined;
  // Reviews saved before the head-to-head version carry no split; never show from those.
  if (![review.topRanked, review.otherRanked, review.neither].every((v) => typeof v === 'number' && Number.isFinite(v))) {
    return undefined;
  }
  const split = commonSplit(review, ranking);
  const commonLeads = split.common > split.panel && split.common > split.neither;
  if (!commonLeads) return undefined;

  const shown = split.separate
    .filter((c) => c.likelihood > split.topRanked)
    .sort((a, b) => b.likelihood - a.likelihood)
    .slice(0, maxShown);
  if (shown.length === 0) return undefined;

  return {
    shown,
    unexplained: Array.isArray(review.unexplained) ? review.unexplained.filter((u) => typeof u === 'string' && u.trim()) : [],
    summary: typeof review.summary === 'string' ? review.summary : '',
    split: { common: split.common, panel: split.panel, neither: split.neither, topRanked: split.topRanked },
  };
}
