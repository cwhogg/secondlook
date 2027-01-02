/**
 * POST /api/assistant/[runId]/questions/answer — saves answers to further
 * questions onto the person's record. An answer to a question that was never
 * asked is dropped. An answer can be changed: the last one given stands.
 */
import { z } from 'zod';
import { bumpStat, logAccountEvent } from '@/lib/accounts/store';
import { json, sameOrigin } from '@/lib/accounts/session';
import { ownedRun } from '@/lib/assistant/access';
import { answeredQuestions } from '@/lib/assistant/followup';
import { updateAssistantCase } from '@/lib/assistant/store';
import { answerSchema } from '@/lib/interview/http';

export const runtime = 'nodejs';

const schema = z.object({ answers: z.array(answerSchema).min(1).max(10) });

export async function POST(request: Request, { params }: { params: { runId: string } }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const owned = await ownedRun(request, params.runId);
  if ('error' in owned) return owned.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  let saved = 0;
  const c = await updateAssistantCase(owned.account.id, owned.run.id, (c) => {
    for (const raw of parsed.data.answers) {
      const round = (c.followups ?? []).find((r) => r.asked.some((q) => q.id === raw.qid));
      if (!round) continue;
      round.answers = [...round.answers.filter((a) => a.qid !== raw.qid), { ...raw, at: new Date().toISOString() }];
      saved++;
    }
  });
  if (saved === 0) return json({ error: 'not-asked' }, 400);
  await bumpStat('more_questions_answer', saved);
  await logAccountEvent(owned.account.id, 'more_questions_answer', String(saved));
  return json({ ok: true, answered: answeredQuestions(c.followups).length });
}
