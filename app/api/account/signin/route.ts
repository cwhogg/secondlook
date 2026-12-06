import { z } from 'zod';
import { dummyHash, verifyPassword } from '@/lib/accounts/password';
import { allow, bumpStat, createSession, getAccount, getAccountByEmail, logAccountEvent, normalizeEmail, touchAccount } from '@/lib/accounts/store';
import { clientKey, json, sameOrigin, sessionCookie, toAccountView } from '@/lib/accounts/session';
import { claimRun, saveIntakeIfPresent } from '@/lib/accounts/claim';

export const runtime = 'nodejs';

const Body = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(200),
  requestId: z.string().optional(),
  intake: z.unknown().optional(),
});

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  const { email, password, requestId, intake } = parsed.data;

  // Limits per address and per email slow down password guessing.
  const okIp = await allow('signin-ip', clientKey(request), 30, 900);
  const okEmail = await allow('signin-email', normalizeEmail(email), 10, 900);
  if (!okIp || !okEmail) return json({ error: 'rate-limited' }, 429);

  try {
    const found = await getAccountByEmail(email);
    // Verify against a throwaway hash when the email is unknown, so the
    // response does not reveal which emails have accounts.
    const valid = await verifyPassword(password, found?.passwordHash || (await dummyHash()));
    if (!found || !valid) return json({ error: 'wrong-credentials' }, 401);

    const token = await createSession(found);
    const returned = await touchAccount(found);
    // An intake already saved on the account is not overwritten by whatever this browser holds.
    if (!found.intake) await saveIntakeIfPresent(found, intake);
    const claim = await claimRun(found, requestId);
    await bumpStat('signin');
    if (returned) await bumpStat('return_visit');
    await logAccountEvent(found.id, 'signin');

    const account = (await getAccount(found.id)) || found;
    return json({ ok: true, claim, account: await toAccountView(account) }, 200, { 'Set-Cookie': sessionCookie(token) });
  } catch (err: any) {
    console.error('[account] signin failed:', err?.message);
    return json({ error: 'server' }, 500);
  }
}
