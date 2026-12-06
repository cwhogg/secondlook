import { z } from 'zod';
import { hashPassword } from '@/lib/accounts/password';
import { allow, bumpStat, createAccount, createSession, getAccount, logAccountEvent } from '@/lib/accounts/store';
import { CONSENT_VERSION, clientKey, json, sameOrigin, sessionCookie, toAccountView } from '@/lib/accounts/session';
import { claimRun, saveIntakeIfPresent } from '@/lib/accounts/claim';

export const runtime = 'nodejs';

const Body = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(200),
  // "I am 18 or older and this account is mine" — required; a child's case is entered by their parent or guardian.
  adult: z.literal(true),
  requestId: z.string().optional(),
  intake: z.unknown().optional(),
  source: z.enum(['waiting', 'gate', 'results', 'page']).optional(),
});

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  if (!(await allow('signup', clientKey(request), 10, 3600))) return json({ error: 'rate-limited' }, 429);

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return json({ error: 'invalid', field }, 400);
  }
  const { email, password, requestId, intake, source } = parsed.data;

  try {
    const created = await createAccount({
      email,
      passwordHash: await hashPassword(password),
      consentVersion: CONSENT_VERSION,
    });
    if (!created) return json({ error: 'exists' }, 409);

    const token = await createSession(created);
    await saveIntakeIfPresent(created, intake);
    const claim = await claimRun(created, requestId);
    await bumpStat(source === 'results' ? 'signup_after_result' : 'signup');
    await logAccountEvent(created.id, 'signup', source);

    const account = (await getAccount(created.id)) || created;
    return json({ ok: true, claim, account: await toAccountView(account) }, 200, { 'Set-Cookie': sessionCookie(token) });
  } catch (err: any) {
    console.error('[account] signup failed:', err?.message);
    return json({ error: 'server' }, 500);
  }
}
