/**
 * Unit tests for the common-explanations display gate.
 *
 * Run with:
 *   node --test --experimental-strip-types lib/pipeline/common-gate.test.ts
 *
 * The gate is the only thing standing between "the reviewer listed a common
 * condition" and "the visitor is shown it", so its rule is pinned here:
 * shown only when "a common condition" is the most likely of the three
 * outcomes (common / the panel's list / neither). No fixed cutoff.
 */

import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { gateCommonExplanations, commonSplit, normalizeCommonSplit } from './common-gate.ts';

const common = (name: string, likelihood: number) => ({
  name,
  likelihood,
  evidenceFor: [],
  evidenceAgainst: [],
  settlingTest: '',
});
const review = (cands: ReturnType<typeof common>[], topRanked: number, otherRanked: number, neither: number, extra = {}) =>
  ({ candidates: cands, topRanked, otherRanked, neither, unexplained: [], summary: '', model: 'm', durationMs: 0, tokensUsed: 0, ...extra }) as any;
const ranked = (diagnosis: string, score = 30) => ({ diagnosis, evidenceScore: score, confidenceScore: score }) as any;
const R = [ranked('Rare A'), ranked('Rare B')];
const names = (block: ReturnType<typeof gateCommonExplanations>) => block?.shown.map((c) => c.name) ?? null;

describe('normalizeCommonSplit', () => {
  it('rescales so the parts add up to 100', () => {
    const n = normalizeCommonSplit({ candidates: [common('X', 83)], topRanked: 82, otherRanked: 0, neither: 0 })!;
    const total = n.candidates[0].likelihood + n.topRanked + n.otherRanked + n.neither;
    assert.ok(Math.abs(total - 100) < 0.2, `total ${total}`);
    assert.ok(n.candidates[0].likelihood < 51 && n.topRanked < 50);
  });

  it('leaves a split that already adds up to 100 unchanged', () => {
    const n = normalizeCommonSplit({ candidates: [common('X', 45), common('Y', 20)], topRanked: 5, otherRanked: 10, neither: 20 })!;
    assert.deepEqual([n.candidates[0].likelihood, n.candidates[1].likelihood, n.topRanked, n.otherRanked, n.neither], [45, 20, 5, 10, 20]);
  });

  it('returns null when there is nothing to scale', () => {
    assert.equal(normalizeCommonSplit({ candidates: [], topRanked: 0, otherRanked: 'x', neither: undefined }), null);
  });
});

describe('gateCommonExplanations — "common leads"', () => {
  it('shows when common is ahead of the panel list and of "neither"', () => {
    const block = gateCommonExplanations(review([common('Patellofemoral pain', 45), common('Chondral injury', 20), common('Bone stress injury', 7)], 5, 10, 13), R);
    assert.deepEqual(names(block), ['Patellofemoral pain', 'Chondral injury', 'Bone stress injury']);
    assert.deepEqual(block?.split, { common: 72, panel: 15, neither: 13, topRanked: 5 });
  });

  it('shows on a thin lead (option 1 has no margin)', () => {
    assert.deepEqual(names(gateCommonExplanations(review([common('X', 40)], 30, 5, 25), R)), ['X']);
  });

  it('withholds when the panel list is ahead', () => {
    assert.equal(names(gateCommonExplanations(review([common('X', 10)], 80, 5, 5), R)), null);
  });

  it('withholds on a tie with the panel list', () => {
    assert.equal(names(gateCommonExplanations(review([common('X', 40)], 30, 10, 20), R)), null);
  });

  it('withholds a low common chance when "neither" leads', () => {
    assert.equal(names(gateCommonExplanations(review([common('X', 20)], 5, 5, 70), R)), null);
  });

  it('lists only candidates individually more likely than the first-ranked condition', () => {
    const block = gateCommonExplanations(review([common('X', 40), common('Y', 12), common('Z', 8)], 10, 10, 20), R);
    assert.deepEqual(names(block), ['X', 'Y']);
  });

  it('shows nothing when common leads only as a group and no single candidate beats the first-ranked condition', () => {
    assert.equal(names(gateCommonExplanations(review([common('W', 15), common('X', 15), common('Y', 15), common('Z', 15)], 20, 5, 15), R)), null);
  });

  it('shows at most three, most likely first', () => {
    const block = gateCommonExplanations(review([common('A1', 15), common('B1', 30), common('C1', 20), common('D1', 25)], 2, 3, 5), R);
    assert.deepEqual(names(block), ['B1', 'D1', 'C1']);
  });

  it('counts a candidate already in the ranked list as part of the panel list', () => {
    const ranking = [ranked('Rare A'), ranked('Osteomalacia secondary to vitamin D deficiency', 9)];
    const r = review([common('Osteomalacia', 70)], 10, 10, 10);
    assert.deepEqual(commonSplit(r, ranking).common, 0);
    assert.deepEqual(commonSplit(r, ranking).panel, 90);
    assert.equal(names(gateCommonExplanations(r, ranking)), null);
  });

  it('returns undefined for empty or missing input', () => {
    assert.equal(gateCommonExplanations(review([], 80, 10, 10), R), undefined);
    assert.equal(gateCommonExplanations(undefined, R), undefined);
    assert.equal(gateCommonExplanations(null, R), undefined);
  });

  it('never shows from a review saved before the head-to-head version (no split)', () => {
    const old = { candidates: [{ name: 'X', fitScore: 90, evidenceFor: [], evidenceAgainst: [], settlingTest: '' }], unexplained: [] } as any;
    assert.equal(gateCommonExplanations(old, R), undefined);
  });

  it('carries the reviewer summary and unexplained findings', () => {
    const block = gateCommonExplanations(review([common('X', 70)], 10, 5, 15, { unexplained: ['pain out of proportion'], summary: 'Fits most of the picture.' }), R);
    assert.deepEqual(block?.unexplained, ['pain out of proportion']);
    assert.equal(block?.summary, 'Fits most of the picture.');
  });
});
