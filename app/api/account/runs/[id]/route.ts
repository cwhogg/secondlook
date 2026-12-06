import { deleteProdRun, getProdRun } from '@/lib/admin/prod-runs';
import { bumpStat, getAccount, logAccountEvent, saveAccount } from '@/lib/accounts/store';
import { currentAccount, json, sameOrigin } from '@/lib/accounts/session';
import { deleteAssistantCase } from '@/lib/assistant/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** A saved report, for its owner only. Same shape as /api/get-analysis/[requestId]. */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const account = await currentAccount(request);
  if (!account) return json({ error: 'signed-out' }, 401);
  if (!account.runIds.includes(params.id)) return json({ error: 'not-found' }, 404);
  const run = await getProdRun(params.id);
  if (!run || run.accountId !== account.id) return json({ error: 'not-found' }, 404);
  await bumpStat('report_reopened');
  await logAccountEvent(account.id, 'report_reopened', run.id);
  return json({
    status: 'complete',
    analysisResult: run.analysisResult,
    refinedResult: run.refinedResult,
    integrativeId: run.integrativeIds?.[run.integrativeIds.length - 1],
    patientCase: run.patientCase,
    durationMs: run.durationMs,
    createdAt: run.createdAt,
  });
}

/** Permanently delete one saved report. */
export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const account = await currentAccount(request);
  if (!account) return json({ error: 'signed-out' }, 401);
  if (!account.runIds.includes(params.id)) return json({ error: 'not-found' }, 404);
  const run = await getProdRun(params.id);
  if (run && run.accountId === account.id) await deleteProdRun(params.id);
  await deleteAssistantCase(account.id, params.id);
  const fresh = (await getAccount(account.id)) || account;
  fresh.runIds = fresh.runIds.filter((r) => r !== params.id);
  await saveAccount(fresh);
  return json({ ok: true });
}
