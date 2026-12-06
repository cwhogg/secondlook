import { z } from 'zod';
import { getAccount } from '@/lib/accounts/store';
import { currentAccount, json, sameOrigin, toAccountView } from '@/lib/accounts/session';
import { claimRun, saveIntakeIfPresent } from '@/lib/accounts/claim';

export const runtime = 'nodejs';

const Body = z.object({ requestId: z.string().optional(), intake: z.unknown().optional() });

/** Save the run (and the intake answers) the signed-in visitor is looking at to their account. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const account = await currentAccount(request);
  if (!account) return json({ error: 'signed-out' }, 401);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  try {
    await saveIntakeIfPresent(account, parsed.data.intake);
    const claim = await claimRun(account, parsed.data.requestId);
    const fresh = (await getAccount(account.id)) || account;
    return json({ ok: true, claim, account: await toAccountView(fresh) });
  } catch (err: any) {
    console.error('[account] claim failed:', err?.message);
    return json({ error: 'server' }, 500);
  }
}
