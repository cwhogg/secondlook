import { z } from 'zod';
import { bumpStat } from '@/lib/accounts/store';
import { json, sameOrigin } from '@/lib/accounts/session';
import { ownedRun } from '@/lib/assistant/access';
import { updateAssistantCase } from '@/lib/assistant/store';

export const runtime = 'nodejs';

const Body = z.object({ messageId: z.string().max(80), value: z.enum(['up', 'down']) });

/** Thumbs up or down on one answer. */
export async function POST(request: Request, { params }: { params: { runId: string } }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const owned = await ownedRun(request, params.runId);
  if ('error' in owned) return owned.error;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  let changed = false;
  await updateAssistantCase(owned.account.id, owned.run.id, (c) => {
    const m = c.messages.find((x) => x.id === parsed.data.messageId && x.role === 'assistant');
    if (m && m.feedback !== parsed.data.value) {
      m.feedback = parsed.data.value;
      changed = true;
    }
  });
  if (changed) await bumpStat(parsed.data.value === 'up' ? 'assistant_thumbs_up' : 'assistant_thumbs_down');
  return json({ ok: true });
}
