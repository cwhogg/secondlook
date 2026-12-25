// node --test --experimental-strip-types lib/intake/history-check.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEW_FINDINGS, NO_REPORT, historyNotices, readReportCheck } from './history-check.ts';

test('a history read into few symptoms gets the few-findings notice', () => {
  assert.deepEqual(historyNotices(3, NO_REPORT), [{ kind: 'few-findings', findings: 3 }]);
  assert.deepEqual(historyNotices(1, null), [{ kind: 'few-findings', findings: 1 }]);
  assert.deepEqual(historyNotices(FEW_FINDINGS + 1, NO_REPORT), []);
  assert.deepEqual(historyNotices(12, null), []);
});

test('no symptoms at all is left to the Review step\'s own message', () => {
  assert.deepEqual(historyNotices(0, NO_REPORT), []);
});

test('a report whose results cannot be told from the text gets its notice, ahead of the few-findings one', () => {
  const report = { containsReport: true, reportKind: 'infection PCR panel', resultsUnclear: true };
  assert.deepEqual(historyNotices(9, report), [{ kind: 'report-unclear', reportKind: 'infection PCR panel' }]);
  assert.deepEqual(historyNotices(2, report), [
    { kind: 'report-unclear', reportKind: 'infection PCR panel' },
    { kind: 'few-findings', findings: 2 },
  ]);
});

test('a report with readable results gets no notice', () => {
  assert.deepEqual(historyNotices(9, { containsReport: true, reportKind: 'blood count', resultsUnclear: false }), []);
});

test('the model\'s answer is read tolerantly', () => {
  assert.deepEqual(readReportCheck(null), NO_REPORT);
  assert.deepEqual(readReportCheck('yes'), NO_REPORT);
  assert.deepEqual(readReportCheck({ containsReport: 'true', resultsUnclear: true }), NO_REPORT);
  assert.deepEqual(readReportCheck({ containsReport: false, resultsUnclear: true }), NO_REPORT);
  assert.deepEqual(readReportCheck({ containsReport: true, reportKind: '  lab \n panel ', resultsUnclear: true }), {
    containsReport: true,
    reportKind: 'lab panel',
    resultsUnclear: true,
  });
  assert.deepEqual(readReportCheck({ containsReport: true, reportKind: 7 }), { containsReport: true, reportKind: null, resultsUnclear: false });
});
