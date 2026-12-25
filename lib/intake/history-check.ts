/**
 * What the Review step tells a visitor about a history that will give a weak
 * analysis. Added 2026-12-25 after a run whose history was one sentence plus a
 * lab report that marked its results by highlighting: it was read into three
 * general findings, no ranked condition met a single diagnostic criterion, and
 * nothing had told the visitor why.
 *
 * Two notices, both advice only. They never block submitting, never change
 * what is sent to the analysis, and never enter a prompt.
 *
 *  - few findings: decided here in code, from the number of symptoms read.
 *  - a test report whose results cannot be told from the text: a small model
 *    call (app/api/intake-check) answers that one question; this file decides
 *    what to do with the answer.
 *
 * Pure functions, no I/O: see history-check.test.ts.
 */

/** What the model call reports about a test report inside the history. */
export interface ReportCheck {
  /** The text includes a medical document (lab report, test panel, imaging report, clinic letter). */
  containsReport: boolean;
  /** A few words naming it ("tick-borne infection PCR panel"), or null. */
  reportKind: string | null;
  /** It reports test results, but the text does not say what they were. */
  resultsUnclear: boolean;
}

export const NO_REPORT: ReportCheck = { containsReport: false, reportKind: null, resultsUnclear: false };

/**
 * At or below this many symptoms the visitor is asked for more. Three is a
 * judgement, not a measurement: scoring works by matching findings to a
 * condition's criteria, and the run that prompted this had three.
 */
export const FEW_FINDINGS = 3;

/** A history shorter than this is not sent to the model: a test report is longer. */
export const REPORT_CHECK_MIN_CHARS = 400;

export type HistoryNotice =
  | { kind: 'few-findings'; findings: number }
  | { kind: 'report-unclear'; reportKind: string | null };

/** The model's JSON, read tolerantly: anything malformed means "no report". */
export function readReportCheck(raw: unknown): ReportCheck {
  if (!raw || typeof raw !== 'object') return NO_REPORT;
  const r = raw as Record<string, unknown>;
  const containsReport = r.containsReport === true;
  if (!containsReport) return NO_REPORT;
  const kind = typeof r.reportKind === 'string' ? r.reportKind.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  return { containsReport: true, reportKind: kind || null, resultsUnclear: r.resultsUnclear === true };
}

/**
 * The notices to show. `findings` is the number of symptoms read from the
 * history. No symptoms at all has its own message on the Review step, so the
 * few-findings notice starts at one.
 */
export function historyNotices(findings: number, report: ReportCheck | null): HistoryNotice[] {
  const out: HistoryNotice[] = [];
  if (report?.containsReport && report.resultsUnclear) out.push({ kind: 'report-unclear', reportKind: report.reportKind });
  if (findings >= 1 && findings <= FEW_FINDINGS) out.push({ kind: 'few-findings', findings });
  return out;
}
