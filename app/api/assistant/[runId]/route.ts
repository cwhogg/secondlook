import { getProdRun } from '@/lib/admin/prod-runs';
import { json } from '@/lib/accounts/session';
import { compareRuns, ownedRun, rankingSummary } from '@/lib/assistant/access';
import { conversationOf } from '@/lib/assistant/conversations';
import { buildChecklist } from '@/lib/assistant/record';
import { getAssistantCase } from '@/lib/assistant/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Everything the assistant page shows for one saved report. */
export async function GET(request: Request, { params }: { params: { runId: string } }) {
  const owned = await ownedRun(request, params.runId);
  if ('error' in owned) return owned.error;
  const { account, run } = owned;
  const c = await getAssistantCase(account.id, run.id);

  // The report made just before this one, if any, for "what changed".
  let changes = null;
  const older = account.runIds.slice(account.runIds.indexOf(run.id) + 1);
  for (const id of older) {
    const previous = await getProdRun(id);
    if (previous && previous.accountId === account.id && previous.createdAt < run.createdAt) {
      changes = { previousCreatedAt: previous.createdAt, ...compareRuns(previous, run) };
      break;
    }
  }

  return json({
    report: {
      id: run.id,
      createdAt: run.createdAt,
      refined: !!run.refinedResult,
      ranking: rankingSummary(run),
      integrativeId: run.integrativeIds?.[run.integrativeIds.length - 1],
      urgentSigns: run.analysisResult.nextSteps?.redFlags || [],
    },
    checklist: buildChecklist(run).map((i) => ({ ...i, done: !!c.checklist[i.key]?.done })),
    additions: c.additions,
    // The log of removed statements and lookups is for measurement, not for the visitor.
    messages: c.messages.map(({ removed, lookups, ...m }) => ({ ...m, conversationId: conversationOf(m) })),
    changes,
  });
}
