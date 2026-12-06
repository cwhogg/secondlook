import { randomUUID } from 'crypto';
import { z } from 'zod';
import { bumpStat, logAccountEvent } from '@/lib/accounts/store';
import { json, sameOrigin } from '@/lib/accounts/session';
import { ownedRun } from '@/lib/assistant/access';
import { updateAssistantCase } from '@/lib/assistant/store';

export const runtime = 'nodejs';

const MAX_ADDITIONS = 40;
const Add = z.object({
  kind: z.enum(['note', 'document']),
  text: z.string().trim().min(3).max(20000),
  sourceName: z.string().trim().max(200).optional(),
});
const Remove = z.object({ id: z.string().max(80) });

/**
 * Save new information to the case. The browser shows the text back to the
 * visitor first (typed, or read from an upload) and only sends it here once
 * they confirm it, so nothing is saved unreviewed.
 */
export async function POST(request: Request, { params }: { params: { runId: string } }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const owned = await ownedRun(request, params.runId);
  if ('error' in owned) return owned.error;
  const parsed = Add.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  let full = false;
  const c = await updateAssistantCase(owned.account.id, owned.run.id, (c) => {
    if (c.additions.length >= MAX_ADDITIONS) {
      full = true;
      return;
    }
    c.additions.push({ id: `add_${randomUUID()}`, at: new Date().toISOString(), ...parsed.data });
  });
  if (full) return json({ error: 'too-many' }, 400);
  await bumpStat('assistant_addition');
  await logAccountEvent(owned.account.id, 'assistant_addition', parsed.data.kind);
  return json({ ok: true, additions: c.additions });
}

export async function DELETE(request: Request, { params }: { params: { runId: string } }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const owned = await ownedRun(request, params.runId);
  if ('error' in owned) return owned.error;
  const parsed = Remove.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  const c = await updateAssistantCase(owned.account.id, owned.run.id, (c) => {
    c.additions = c.additions.filter((a) => a.id !== parsed.data.id);
  });
  return json({ ok: true, additions: c.additions });
}
