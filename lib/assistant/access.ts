/** Shared by the assistant routes: the signed-in account and a report it owns. */
import type { AccountRecord } from '../types/account';
import { getProdRun, type ProdRunRecord } from '../admin/prod-runs';
import { currentAccount, json } from '../accounts/session';

export async function ownedRun(
  request: Request,
  runId: string,
): Promise<{ account: AccountRecord; run: ProdRunRecord } | { error: Response }> {
  const account = await currentAccount(request);
  if (!account) return { error: json({ error: 'signed-out' }, 401) };
  if (!account.runIds.includes(runId)) return { error: json({ error: 'not-found' }, 404) };
  const run = await getProdRun(runId);
  if (!run || run.accountId !== account.id) return { error: json({ error: 'not-found' }, 404) };
  return { account, run };
}

const norm = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const ranking = (run: ProdRunRecord) =>
  (run.refinedResult?.differentialDiagnoses || run.analysisResult.differentialDiagnoses || []).filter((d) => !d.expansionSource);

export interface RankRow {
  name: string;
  score: number;
  /** Position and score in the previous report; null when it was not on that list. */
  previousRank: number | null;
  previousScore: number | null;
}

/** What moved between an earlier report and this one (top of both lists). */
export function compareRuns(previous: ProdRunRecord, current: ProdRunRecord): { rows: RankRow[]; dropped: string[] } {
  const before = ranking(previous).slice(0, 10);
  const after = ranking(current).slice(0, 8);
  const find = (name: string) => before.findIndex((d) => norm(d.displayName || d.diagnosis) === norm(name) || norm(d.diagnosis) === norm(name));
  const rows = after.map((d) => {
    const i = find(d.displayName || d.diagnosis);
    return {
      name: d.displayName || d.diagnosis,
      score: d.evidenceScore ?? d.confidenceScore,
      previousRank: i >= 0 ? i + 1 : null,
      previousScore: i >= 0 ? before[i].evidenceScore ?? before[i].confidenceScore : null,
    };
  });
  const kept = new Set(rows.filter((r) => r.previousRank !== null).map((r) => r.previousRank));
  const dropped = before.slice(0, 5).filter((_, i) => !kept.has(i + 1)).map((d) => d.displayName || d.diagnosis);
  return { rows, dropped };
}

export function rankingSummary(run: ProdRunRecord): { name: string; score: number }[] {
  return ranking(run).slice(0, 5).map((d) => ({ name: d.displayName || d.diagnosis, score: d.evidenceScore ?? d.confidenceScore }));
}
