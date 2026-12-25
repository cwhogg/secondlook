// node --test --experimental-strip-types lib/agents/lookup-guard.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outgoingQueryProblem } from './lookup-guard.ts';

const VISITOR = [
  'burning pain in my hands and feet, worse with heat or exercise',
  'the optician saw a whorl pattern on my cornea',
  'maternal uncle had kidney failure in his forties',
];

test('medical search terms are allowed', () => {
  for (const q of [
    'Fabry disease diagnostic criteria',
    'GLA c.644A>G',
    'GLA p.N215S',
    'angiokeratoma hypohidrosis proteinuria differential diagnosis',
    'McDonald criteria 2017 multiple sclerosis',
    'cornea verticillata',
    'alpha-galactosidase A deficiency',
    'HLA-B27 uveitis',
    'glycogen storage disease type I',
    'ME/CFS diagnostic criteria',
    'HER-2 positive breast cancer',
  ]) {
    assert.equal(outgoingQueryProblem(q, VISITOR), null, q);
  }
});

test('a query that repeats four or more of the visitor\'s words in a row is refused', () => {
  assert.equal(outgoingQueryProblem('burning pain in my hands and feet', VISITOR), 'contains a personal pronoun');
  assert.equal(outgoingQueryProblem('whorl pattern on cornea optician saw a whorl pattern', VISITOR), "repeats the patient's own wording");
  assert.equal(outgoingQueryProblem('uncle had kidney failure in forties', VISITOR), "repeats the patient's own wording");
  // The medical term for the same thing is fine.
  assert.equal(outgoingQueryProblem('acroparesthesia heat intolerance', VISITOR), null);
});

test('ages and dates are refused', () => {
  assert.equal(outgoingQueryProblem('34 year old male acroparesthesia', VISITOR), 'contains an age');
  assert.equal(outgoingQueryProblem('34-year-old with proteinuria', VISITOR), 'contains an age');
  assert.equal(outgoingQueryProblem('proteinuria aged 34', VISITOR), 'contains an age');
  assert.equal(outgoingQueryProblem('onset 6 weeks proteinuria', VISITOR), 'contains an age');
  assert.equal(outgoingQueryProblem('stroke 12/03/2024', VISITOR), 'contains a date');
  assert.equal(outgoingQueryProblem('stroke March 2024', VISITOR), 'contains a date');
  assert.equal(outgoingQueryProblem('rash since last month', VISITOR), 'contains a date');
});

test('sentences and long queries are refused', () => {
  assert.equal(outgoingQueryProblem('What causes angiokeratoma?', VISITOR), 'reads as a sentence, not a search term');
  assert.equal(outgoingQueryProblem('Patient has angiokeratoma. Also proteinuria', VISITOR), 'reads as a sentence, not a search term');
  assert.equal(outgoingQueryProblem('one two three four five six seven eight nine ten eleven twelve thirteen', VISITOR), 'more than 12 words');
  assert.equal(outgoingQueryProblem('x'.repeat(121), VISITOR), 'longer than 120 characters');
  assert.equal(outgoingQueryProblem('   ', VISITOR), 'empty query');
});

test('personal pronouns are refused', () => {
  assert.equal(outgoingQueryProblem('her mother stroke proteinuria', VISITOR), 'contains a personal pronoun');
  assert.equal(outgoingQueryProblem('my cornea whorl', VISITOR), 'contains a personal pronoun');
  assert.equal(outgoingQueryProblem("I've had proteinuria", VISITOR), 'contains a personal pronoun');
});
