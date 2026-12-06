import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeCheck } from './checks.ts';

const record = [
  { id: 'C1', label: 'Lab results you provided', text: 'Creatine kinase: 8,000 U/L' },
  { id: 'C2', label: 'Report: number 1 on your list, Fabry disease', text: 'Ranked 1. Criteria-fit score 95 of 100.' },
];
const sources = [
  { id: 'S1', kind: 'pubmed' as const, sourceName: 'PubMed', title: 'A study', date: '2023 Apr', text: 'Abstract: Of 120 patients, 60% improved within two years.' },
];
const run = (s: any[]) => codeCheck(s, record, sources);

test('a case statement citing the record is kept', () => {
  const r = run([{ kind: 'case', text: 'Your creatine kinase was 8,000 U/L.', cites: ['C1'] }]);
  assert.equal(r.kept.length, 1);
});
test('a number that is not in the cited item is removed', () => {
  const r = run([{ kind: 'case', text: 'Your creatine kinase was 9,000 U/L.', cites: ['C1'] }]);
  assert.equal(r.kept.length, 0);
  assert.match(r.removed[0].reason, /number not found/);
});
test('a condition statement must cite a looked-up source', () => {
  const r = run([{ kind: 'condition', text: 'This condition usually progresses slowly.', cites: ['C2'] }]);
  assert.equal(r.kept.length, 0);
});
test('a condition statement with its number in the source is kept', () => {
  const r = run([{ kind: 'condition', text: 'In one study of 120 patients, 60% improved within 2 years.', cites: ['S1'] }]);
  assert.equal(r.kept.length, 1);
});
test('a made-up percentage is removed even with a real source', () => {
  const r = run([{ kind: 'condition', text: 'About 85% of patients improve.', cites: ['S1'] }]);
  assert.equal(r.kept.length, 0);
});
test('a statement with no citation is removed', () => {
  const r = run([{ kind: 'condition', text: 'Enzyme replacement is available.', cites: [] }]);
  assert.equal(r.kept.length, 0);
  assert.equal(r.removed[0].removedBy, 'code');
});
test('a citation that does not exist does not count', () => {
  const r = run([{ kind: 'condition', text: 'Enzyme replacement is available.', cites: ['S9'] }]);
  assert.equal(r.kept.length, 0);
});
test('a case statement may not lean on a looked-up source', () => {
  const r = run([{ kind: 'case', text: 'You are likely to improve.', cites: ['C1', 'S1'] }]);
  assert.equal(r.kept.length, 0);
});
test('a general statement may not carry a number or an outcome claim', () => {
  assert.equal(run([{ kind: 'general', text: 'Most people survive 10 years.', cites: [] }]).kept.length, 0);
  assert.equal(run([{ kind: 'general', text: 'The prognosis is good.', cites: [] }]).kept.length, 0);
  assert.equal(run([{ kind: 'general', text: 'Your specialist is the right person to confirm this.', cites: [] }]).kept.length, 1);
});
test('a not-established statement is kept and carries no citation', () => {
  const r = run([{ kind: 'not-established', text: 'How this variant affects severity is not established in the sources searched.', cites: ['S1'] }]);
  assert.equal(r.kept.length, 1);
  assert.deepEqual(r.kept[0].cites, []);
});
test('digits inside a variant name or trial id are not treated as quantities', () => {
  const r = run([{ kind: 'condition', text: 'The N215S variant (c.644A>G) is discussed in this study; see also NCT07235709.', cites: ['S1'] }]);
  assert.equal(r.kept.length, 1);
});
