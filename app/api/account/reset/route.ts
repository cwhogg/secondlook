import { z } from 'zod';
import { hashPassword } from '@/lib/accounts/password';
import { allow, consumeResetToken, createSession, getAccount, logAccountEvent, saveAccount } from '@/lib/accounts/store';
import { clientKey, json, sameOrigin, sessionCookie } from '@/lib/accounts/session';

export const runtime = 'nodejs';

const Body = z.object({ token: z.string().min(20).max(200), password: z.string().min(8).max(200) });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  if (!(await allow('reset', clientKey(request), 10, 3600))) return json({ error: 'rate-limited' }, 429);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid', field: parsed.error.issues[0]?.path[0] }, 400);

  try {
    const id = await consumeResetToken(parsed.data.token);
    const account = id ? await getAccount(id) : null;
    if (!account) return json({ error: 'link-expired' }, 400);
    account.passwordHash = await hashPassword(parsed.data.password);
    // Signs out every device that was signed in with the old password.
    account.sessionVersion = (account.sessionVersion || 0) + 1;
    await saveAccount(account);
    await logAccountEvent(account.id, 'password_reset');
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(await createSession(account)) });
  } catch (err: any) {
    console.error('[account] reset failed:', err?.message);
    return json({ error: 'server' }, 500);
  }
}
