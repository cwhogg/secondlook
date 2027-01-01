/**
 * How long the analysis usually has left, for the waiting screen.
 *
 * The figures are medians measured on 2026-12-31 from the 40 most recent
 * saved runs of pipeline version 31.1.0 (total median 344 s): specialists
 * 111 s, combining their lists 8 s, checking against criteria 62 s, ranking
 * 24 s, the double-check 57 s, applying it 16 s, wording and sources 28 s,
 * the report 15 s. Re-measure when a stage's model changes.
 *
 * The screen shows whole minutes, never seconds: a single run can differ
 * from the median by a minute or more, so a seconds countdown would be
 * false precision. When a stage overruns, the estimate holds and the screen
 * says it is taking longer than usual.
 */

/** The points the analysis reports, in order. */
export type Milestone = 'start' | 'triage' | 'specialists' | 'combining' | 'checking' | 'ranking' | 'double-check' | 'applying' | 'wording' | 'report' | 'done';

/** Typical seconds spent in the stage that begins at each milestone. */
const TYPICAL: Record<Milestone, number> = {
  start: 14, // reading the history (skipped when the review's reading is reused)
  triage: 8,
  specialists: 111,
  combining: 8,
  checking: 62,
  ranking: 24,
  'double-check': 57,
  applying: 16,
  wording: 28,
  report: 15,
  done: 0,
};
const ORDER: Milestone[] = ['start', 'triage', 'specialists', 'combining', 'checking', 'ranking', 'double-check', 'applying', 'wording', 'report', 'done'];

/** Seconds the analysis typically still needs, given the stage it is in and how long it has been there. */
export function secondsLeft(milestone: Milestone, secondsInStage: number): number {
  const at = ORDER.indexOf(milestone);
  if (at < 0 || milestone === 'done') return 0;
  const after = ORDER.slice(at + 1).reduce((sum, m) => sum + TYPICAL[m], 0);
  // However long the stage has run, it is never counted as less than a few seconds from ending.
  return after + Math.max(TYPICAL[milestone] - secondsInStage, Math.min(8, TYPICAL[milestone]));
}

/** True when the current stage has run well past its usual time. */
export function overrunning(milestone: Milestone, secondsInStage: number): boolean {
  return TYPICAL[milestone] > 0 && secondsInStage > TYPICAL[milestone] * 1.7 + 10;
}

/** "About 4 minutes left", in whole minutes. */
export function timeLeftLabel(milestone: Milestone, secondsInStage: number): string {
  if (milestone === 'done') return 'Done';
  if (overrunning(milestone, secondsInStage)) return 'Taking a little longer than usual';
  const s = secondsLeft(milestone, secondsInStage);
  if (s < 50) return 'Less than a minute left';
  const minutes = Math.round(s / 60);
  return `About ${minutes} minute${minutes === 1 ? '' : 's'} left`;
}

/** How far along the analysis is, 0-100, for the bar. */
export function percentDone(milestone: Milestone, secondsInStage: number): number {
  const total = ORDER.reduce((sum, m) => sum + TYPICAL[m], 0);
  const left = secondsLeft(milestone, secondsInStage);
  return Math.max(2, Math.min(99, Math.round(100 * (1 - left / total))));
}
