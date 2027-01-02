/**
 * POST /api/assistant/[runId]/questions — "Answer more questions".
 *
 * Hands back the next set of questions from the report's five AI specialists
 * as server-sent events, so the page can show each one finishing:
 *
 *   data: {"type":"round-started", "specialists":[...]}
 *   data: {"type":"specialist-done", "by":"neurologist", ...}
 *   data: {"type":"choosing"}
 *   data: {"type":"round", "round":{...}, "resumed":true|undefined}
 *   data: {"type":"error", "error":"..."}
 *
 * A set with a question still waiting is finished first: it is returned as
 * it is and no model is called. The same goes for a set that came back empty
 * when nothing has been added since. Nothing here changes a ranking.
 */
import { allow, bumpStat, logAccountEvent } from '@/lib/accounts/store';
import { json, sameOrigin } from '@/lib/accounts/session';
import { ownedRun } from '@/lib/assistant/access';
import { MAX_FOLLOWUP_ROUNDS, nothingNewSince, openRound, publicFollowup } from '@/lib/assistant/followup';
import { reportPanel, runFollowupRound } from '@/lib/assistant/followup-run';
import { getAssistantCase, updateAssistantCase } from '@/lib/assistant/store';
import { sse } from '@/lib/interview/http';

export const runtime = 'nodejs';
export const maxDuration = 120;

export async function POST(request: Request, { params }: { params: { runId: string } }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const owned = await ownedRun(request, params.runId);
  if ('error' in owned) return owned.error;
  const { account, run } = owned;
  const c = await getAssistantCase(account.id, run.id);
  const followups = c.followups ?? [];
  const panel = reportPanel(run);

  const waiting = openRound(followups);
  if (waiting) return sse((send) => send({ type: 'round', panel, round: publicFollowup(waiting), resumed: true }));
  if (nothingNewSince(followups, c.additions)) return sse((send) => send({ type: 'round', panel, round: publicFollowup(followups[followups.length - 1]), resumed: true }));
  if (followups.length >= MAX_FOLLOWUP_ROUNDS) return json({ error: 'no-more-rounds' }, 400);
  if (!(await allow('more-questions', account.id, 8, 3600))) return json({ error: 'rate-limited' }, 429);

  return sse(async (send) => {
    try {
      const round = await runFollowupRound(run, c, (e) => send(e.type === 'round-started' ? { ...e, panel } : e));
      // Read again before writing: an addition saved while the AI specialists worked must not be lost.
      await updateAssistantCase(account.id, run.id, (fresh) => {
        const kept = fresh.followups ?? [];
        fresh.followups = [...kept, { ...round, n: kept.length + 1 }];
      });
      await bumpStat('more_questions_round');
      await logAccountEvent(account.id, 'more_questions_round', `${round.asked.length} questions`);
      send({ type: 'round', panel, round: publicFollowup(round) });
    } catch (err: any) {
      console.error(`[more-questions ${run.id}] failed:`, err?.message);
      send({ type: 'error', error: 'Your AI specialists could not finish. Please try again.' });
    }
  });
}
