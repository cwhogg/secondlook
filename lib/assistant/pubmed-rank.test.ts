import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickTop, scoreCandidate, tierOf, type PubmedCandidate } from './pubmed-rank.ts';

const c = (pmid: string, over: Partial<PubmedCandidate> = {}): PubmedCandidate => ({
  pmid,
  pubTypes: ['Journal Article'],
  year: 2022,
  nihPercentile: 50,
  ...over,
});

test('publication types map to tiers', () => {
  assert.equal(tierOf({ pubTypes: ['Journal Article', 'Practice Guideline'] }), 'guideline');
  assert.equal(tierOf({ pubTypes: ['Consensus Development Conference'] }), 'guideline');
  assert.equal(tierOf({ pubTypes: ['Journal Article', 'Meta-Analysis'] }), 'systematic-review');
  assert.equal(tierOf({ pubTypes: ['Journal Article', 'Review'] }), 'review');
  assert.equal(tierOf({ pubTypes: ['Review'], bookTitle: 'GeneReviews(®)' }), 'genereviews');
  assert.equal(tierOf({ pubTypes: ['Randomized Controlled Trial'] }), 'trial');
  assert.equal(tierOf({ pubTypes: ['Case Reports', 'Journal Article'] }), 'case-report');
  assert.equal(tierOf({ pubTypes: ['Journal Article'] }), 'study');
});

test('a systematic review outranks a review when both are present', () => {
  // "Systematic Review" papers are usually also tagged "Review".
  assert.equal(tierOf({ pubTypes: ['Review', 'Systematic Review'] }), 'systematic-review');
});

test('a guideline outranks a better-cited single study', () => {
  const guideline = c('1', { pubTypes: ['Practice Guideline'], nihPercentile: 40, preferredRank: 3 });
  const study = c('2', { nihPercentile: 99, relevanceRank: 1 });
  assert.ok(scoreCandidate(guideline, 2026) > scoreCandidate(study, 2026));
});

test('among reviews, the better-cited and newer one ranks higher', () => {
  const strong = c('1', { pubTypes: ['Review'], nihPercentile: 95, year: 2023 });
  const weak = c('2', { pubTypes: ['Review'], nihPercentile: 10, year: 2001 });
  assert.ok(scoreCandidate(strong, 2026) > scoreCandidate(weak, 2026));
});

test('a paper too new to be rated is not punished for it', () => {
  const unrated = c('1', { pubTypes: ['Review'], nihPercentile: null, year: 2026 });
  const lowRated = c('2', { pubTypes: ['Review'], nihPercentile: 5, year: 2026 });
  assert.ok(scoreCandidate(unrated, 2026) > scoreCandidate(lowRated, 2026));
});

test('case reports rank last', () => {
  const picked = pickTop(
    [c('case', { pubTypes: ['Case Reports'], nihPercentile: 90 }), c('study'), c('review', { pubTypes: ['Review'] })],
    3,
    2026,
  );
  assert.equal(picked[2].pmid, 'case');
});

test('the most relevant plain-search hit is always kept', () => {
  const reviews = ['a', 'b', 'c', 'd'].map((id, i) => c(id, { pubTypes: ['Review'], nihPercentile: 90, preferredRank: i }));
  const onPoint = c('exact', { pubTypes: ['Case Reports'], nihPercentile: 0, year: 1990, relevanceRank: 0 });
  const picked = pickTop([...reviews, onPoint], 4, 2026).map((x) => x.pmid);
  assert.deepEqual(picked, ['a', 'b', 'c', 'exact']);
});

test('duplicates found by both searches are counted once', () => {
  const picked = pickTop([c('1', { preferredRank: 0 }), c('1', { relevanceRank: 2 }), c('2')], 4, 2026);
  assert.equal(picked.length, 2);
});

test('for variant papers, an old original description is not marked down for its age', () => {
  const original = c('old', { year: 2004, nihPercentile: 60, relevanceRank: 0 });
  const recent = c('new', { year: 2025, nihPercentile: 60, relevanceRank: 1 });
  assert.ok(scoreCandidate(original, 2026) < scoreCandidate(recent, 2026));
  assert.ok(scoreCandidate(original, 2026, { ignoreAge: true }) > scoreCandidate(recent, 2026, { ignoreAge: true }));
});
