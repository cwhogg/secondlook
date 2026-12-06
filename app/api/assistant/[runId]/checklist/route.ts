import { z } from 'zod';
import { bumpStat } from '@/lib/accounts/store';
import { json, sameOrigin } from '@/lib/accounts/session';
import { ownedRun } from '@/lib/assistant/access';
import { buildChecklist } from '@/lib/assistant/record';
import { updateAssistantCase } from '@/lib/assistant/store';

export const runtime = 'nodejs';

const Body = z.object({ key: z.string().max(80), done: z.boolean() });

/** Tick or untick one of the report's next steps. */
export async function POST(request: Request, { params }: { params: { runId: string } }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const owned = await ownedRun(request, params.runId);
  if ('error' in owned) return owned.error;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  if (!buildChecklist(owned.run).some((i) => i.key === parsed.data.key)) return json({ error: 'not-found' }, 404);
  await updateAssistantCase(owned.account.id, owned.run.id, (c) => {
    c.checklist[parsed.data.key] = { done: parsed.data.done, at: new Date().toISOString() };
  });
  if (parsed.data.done) await bumpStat('assistant_checklist_tick');
  return json({ ok: true });
}
