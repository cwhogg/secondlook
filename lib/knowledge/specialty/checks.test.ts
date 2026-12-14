// node --test --experimental-strip-types lib/knowledge/specialty/checks.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeCheckStatements, numbersIn, numbersMissingFromQuote, quoteInSource, sameTitle, tokens } from './checks.ts';

const SOURCE = `Entry criterion: antinuclear antibodies (ANA) at a titer of ≥1:80 on HEp-2 cells or an equivalent positive test (ever).
Additive criteria: within each domain, only the highest weighted criterion is counted toward the total score.
Classify as SLE with a score of 10 or more if entry criterion fulfilled. Fever | 2 | Leukopenia | 3 | Delirium | 2`;

test('a quote is found whatever its spacing, case, quotation marks or dashes', () => {
  assert.equal(quoteInSource('antinuclear antibodies (ANA) at a titer of ≥1:80 on HEp-2 cells', SOURCE), true);
  assert.equal(quoteInSource('Antinuclear  antibodies (ANA) at a titer of >=1:80 on HEp‑2 cells', SOURCE), true);
  assert.equal(quoteInSource('only the highest weighted\ncriterion is counted', SOURCE), true);
});

test('a quote with a changed, added or dropped word is not found', () => {
  assert.equal(quoteInSource('antinuclear antibodies at a titer of 1:160 on HEp-2 cells', SOURCE), false);
  assert.equal(quoteInSource('only the lowest weighted criterion is counted', SOURCE), false);
  assert.equal(quoteInSource('score of 10 or more if entry criterion is fulfilled', SOURCE), false);
});

test('a quote of fewer than four words is never accepted', () => {
  assert.equal(quoteInSource('score of 10', SOURCE), false);
});

test('numbers are read as quantities, not as parts of names', () => {
  assert.deepEqual(numbersIn('8,000 people, 12.5 mg, 60%, ≥10 points'), ['8000', '12.5', '60', '10']);
  assert.deepEqual(numbersIn('HLA-B27, CD4, c.644A>G and type 2A'), []);
});

test('a number in the statement must be in its quote', () => {
  assert.deepEqual(numbersMissingFromQuote('A total score of 10 or more classifies SLE.', 'Classify as SLE with a score of 10 or more'), []);
  assert.deepEqual(numbersMissingFromQuote('A total score of 12 or more classifies SLE.', 'Classify as SLE with a score of 10 or more'), ['12']);
  assert.deepEqual(numbersMissingFromQuote('Two of the criteria are needed.', 'requires two of the following criteria'), []);
  assert.deepEqual(numbersMissingFromQuote('At least 2 criteria are needed.', 'requires two of the following criteria'), []);
});

test('statements are kept or removed with a reason', () => {
  const { kept, removed } = codeCheckStatements(
    [
      { text: 'A positive ANA at a titre of at least 1:80 is the entry criterion.', quote: 'Entry criterion: antinuclear antibodies (ANA) at a titer of ≥1:80 on HEp-2 cells' },
      { text: 'A positive ANA at a titre of at least 1:160 is the entry criterion.', quote: 'Entry criterion: antinuclear antibodies (ANA) at a titer of ≥1:80 on HEp-2 cells' },
      { text: 'Renal biopsy class V lupus nephritis scores 8 points.', quote: 'Renal biopsy Class III or IV lupus nephritis | 10' },
      { text: 'Fever counts.', quote: 'Fever | 2 | Leukopenia | 3' },
    ],
    SOURCE,
  );
  assert.equal(kept.length, 1);
  assert.deepEqual(
    removed.map((r) => r.reason),
    ['number not in the supporting passage or used as a label in the source: 160', 'supporting passage not found in the source text', 'statement too short to stand alone'],
  );
});

test('a number outside the quote passes only as a label the source itself uses', () => {
  const src = tokens('Panel 2. Diagnosis can be made when all four of the following criteria have been met. Published 2016. Relapse occurs in about 20% of patients. Aquaporin 4 antibodies.');
  const quote = 'Diagnosis can be made when all four of the following criteria have been met';
  assert.deepEqual(numbersMissingFromQuote('Definite limbic encephalitis requires all four panel 2 criteria.', quote, src), []);
  assert.deepEqual(numbersMissingFromQuote('The 2016 criteria require all four criteria.', quote, src), []);
  assert.deepEqual(numbersMissingFromQuote('Aquaporin 4 antibody disease is assessed with all four criteria.', quote, src), []);
  // A quantity that the quote does not carry is still refused, even though "20" is somewhere in the source.
  assert.deepEqual(numbersMissingFromQuote('All four criteria are needed and relapse affects 20% of patients.', quote, src), ['20']);
  // A label the source never uses is refused.
  assert.deepEqual(numbersMissingFromQuote('Definite limbic encephalitis requires all four panel 3 criteria.', quote, src), ['3']);
});

test('titles from two indexes are matched as the same work', () => {
  assert.equal(
    sameTitle(
      '2019 European League Against Rheumatism/American College of Rheumatology Classification Criteria for Systemic Lupus Erythematosus.',
      '2019 European League Against Rheumatism/American College of Rheumatology classification criteria for systemic lupus erythematosus',
    ),
    true,
  );
  assert.equal(sameTitle('Classification criteria for systemic lupus erythematosus', 'Classification criteria for systemic sclerosis: an ACR/EULAR initiative'), false);
});
