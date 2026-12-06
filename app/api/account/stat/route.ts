import { z } from 'zod';
import { allow, bumpStat } from '@/lib/accounts/store';
import { clientKey, json, sameOrigin } from '@/lib/accounts/session';

export const runtime = 'nodejs';

// Anonymous daily counters for the steps that happen before an account exists.
const Body = z.object({ stat: z.enum(['card_shown', 'gate_shown', 'skipped']) });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  if (await allow('stat', clientKey(request), 60, 3600)) await bumpStat(parsed.data.stat);
  return json({ ok: true });
}
