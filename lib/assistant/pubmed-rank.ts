// Which PubMed results the assistant reads first. A relevance search returns
// any kind of article; this prefers the kinds a clinician would trust more
// (guidelines, GeneReviews chapters, systematic reviews, reviews), then
// well-cited and recent papers, while always keeping the single most relevant
// hit so a narrow question still gets its most on-point paper.
// Pure functions, no I/O: see pubmed-rank.test.ts.

export type EvidenceTier = 'genereviews' | 'guideline' | 'systematic-review' | 'review' | 'trial' | 'study' | 'case-report';

export interface PubmedCandidate {
  pmid: string;
  /** PubMed publication types, e.g. ["Journal Article", "Review"]. */
  pubTypes: string[];
  /** Set for book chapters, e.g. "GeneReviews(®)". */
  bookTitle?: string;
  year?: number;
  /** NIH iCite percentile (0–100) of the paper's citation rate; null when not yet rated. */
  nihPercentile?: number | null;
  /** Position in the plain relevance search (0 = most relevant), if it appeared there. */
  relevanceRank?: number;
  /** Position in the search limited to guidelines, reviews and GeneReviews, if it appeared there. */
  preferredRank?: number;
}

const TIER_WEIGHT: Record<EvidenceTier, number> = {
  genereviews: 5,
  guideline: 5,
  'systematic-review': 4,
  review: 3,
  trial: 2.5,
  study: 1.5,
  'case-report': 0.5,
};

/** Short label shown to the visitor beside the source. */
export const TIER_LABEL: Record<EvidenceTier, string> = {
  genereviews: 'GeneReviews chapter',
  guideline: 'guideline',
  'systematic-review': 'systematic review',
  review: 'review',
  trial: 'clinical trial',
  study: 'study',
  'case-report': 'case report',
};

/** Sentence given to the writer so it can say what kind of source it is citing. */
export const TIER_DESCRIPTION: Record<EvidenceTier, string> = {
  genereviews: 'GeneReviews chapter (expert-written, peer-reviewed reference on a genetic condition, kept up to date)',
  guideline: 'clinical guideline or consensus statement',
  'systematic-review': 'systematic review or meta-analysis',
  review: 'review article',
  trial: 'clinical trial',
  study: 'single study',
  'case-report': 'case report (one or a few patients)',
};

export function tierOf(c: Pick<PubmedCandidate, 'pubTypes' | 'bookTitle'>): EvidenceTier {
  const types = c.pubTypes.map((t) => t.toLowerCase());
  const has = (re: RegExp) => types.some((t) => re.test(t));
  if (/genereviews/i.test(c.bookTitle || '')) return 'genereviews';
  if (has(/guideline|consensus development conference/)) return 'guideline';
  if (has(/systematic review|meta-analysis/)) return 'systematic-review';
  if (has(/^review$/)) return 'review';
  if (has(/clinical trial|randomized controlled trial/)) return 'trial';
  if (has(/^case reports$/)) return 'case-report';
  return 'study';
}

export interface RankOptions {
  /** Do not favour recent papers. Used for papers about one gene variant, where the original description is often old and still the best source. */
  ignoreAge?: boolean;
}

export function scoreCandidate(c: PubmedCandidate, nowYear: number, opts: RankOptions = {}): number {
  const tier = tierOf(c);
  let score = TIER_WEIGHT[tier];
  // Citation standing: 0 to 2. Papers too new to be rated sit in the middle.
  score += c.nihPercentile == null ? 1 : Math.max(0, Math.min(100, c.nihPercentile)) / 50;
  // Recency. GeneReviews chapters are revised in place, so they count as current.
  const age = tier === 'genereviews' || !c.year || opts.ignoreAge ? 0 : nowYear - c.year;
  if (age <= 5) score += 1;
  else if (age <= 10) score += 0.5;
  else if (age > 20) score -= 1;
  // How near the top of its search it was: up to 2, so an on-topic paper is not
  // displaced by a better-cited one that only touches the subject.
  const rank = Math.min(c.relevanceRank ?? 99, c.preferredRank ?? 99);
  score += 2 * Math.max(0, 1 - rank * 0.12);
  return score;
}

/** The n candidates to read, best first. The most relevant plain-search hit is always kept. */
export function pickTop(candidates: PubmedCandidate[], n: number, nowYear: number, opts: RankOptions = {}): PubmedCandidate[] {
  // A paper found by both searches is one candidate that keeps both positions.
  const byId = new Map<string, PubmedCandidate>();
  for (const c of candidates) {
    const seen = byId.get(c.pmid);
    byId.set(c.pmid, seen ? { ...seen, ...c, relevanceRank: c.relevanceRank ?? seen.relevanceRank, preferredRank: c.preferredRank ?? seen.preferredRank } : c);
  }
  const unique = [...byId.values()];
  const ranked = unique
    .map((c) => ({ c, s: scoreCandidate(c, nowYear, opts) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.c);
  const top = ranked.slice(0, n);
  const mostRelevant = unique.find((c) => c.relevanceRank === 0);
  if (mostRelevant && top.length === n && !top.includes(mostRelevant)) top[n - 1] = mostRelevant;
  return top;
}
