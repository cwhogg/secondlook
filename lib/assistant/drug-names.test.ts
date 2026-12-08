import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distinctIngredients, ingredientKey } from './drug-names.ts';

test('salt and spelling variants of one drug share a key', () => {
  const keys = ['CHLORPROMAZINE HYDROCHLORIDE', 'CHLORPROMAZINE', 'CHLORPROMAZINE HCI', 'Chlorpromazine HCl'].map(ingredientKey);
  assert.deepEqual([...new Set(keys)], ['chlorpromazine']);
});

test('different drugs keep different keys', () => {
  assert.notEqual(ingredientKey('HEMIN'), ingredientKey('GIVOSIRAN SODIUM'));
  assert.notEqual(ingredientKey('INSULIN GLARGINE'), ingredientKey('INSULIN LISPRO'));
});

test('a name made only of salt words is kept whole', () => {
  assert.equal(ingredientKey('POTASSIUM CHLORIDE'), 'potassium chloride');
  assert.notEqual(ingredientKey('POTASSIUM CHLORIDE'), ingredientKey('SODIUM CHLORIDE'));
});

test('each active ingredient is read once, so a drug with one label is not crowded out', () => {
  const counts = [
    { term: 'CHLORPROMAZINE HYDROCHLORIDE', count: 36 },
    { term: 'CHLORPROMAZINE', count: 3 },
    { term: 'CHLORPROMAZINE HCI', count: 2 },
    { term: 'HEMIN', count: 1 },
  ];
  assert.deepEqual(distinctIngredients(counts, 6), ['CHLORPROMAZINE HYDROCHLORIDE', 'HEMIN']);
});

test('the list stops at the maximum', () => {
  const counts = ['A', 'B', 'C', 'D'].map((term) => ({ term }));
  assert.deepEqual(distinctIngredients(counts, 2), ['A', 'B']);
});
