import { z } from 'zod';
import { verifyPassword } from '@/lib/accounts/password';
import { deleteAccountAndData } from '@/lib/accounts/delete';
import { allow } from '@/lib/accounts/store';
import { clearedSessionCookie, clientKey, currentAccount, json, sameOrigin } from '@/lib/accounts/session';

export const runtime = 'nodejs';

const Body = z.object({ password: z.string().min(1).max(200) });

/** Delete the account, its saved intake and every saved report. Asks for the password again. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const account = await currentAccount(request);
  if (!account) return json({ error: 'signed-out' }, 401);
  if (!(await allow('delete', clientKey(request), 10, 900))) return json({ error: 'rate-limited' }, 429);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  if (!(await verifyPassword(parsed.data.password, account.passwordHash))) return json({ error: 'wrong-credentials' }, 401);
  try {
    const { reportsDeleted } = await deleteAccountAndData(account);
    return json({ ok: true, reportsDeleted }, 200, { 'Set-Cookie': clearedSessionCookie() });
  } catch (err: any) {
    console.error('[account] delete failed:', err?.message);
    return json({ error: 'server' }, 500);
  }
}
