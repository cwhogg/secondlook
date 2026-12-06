import { z } from 'zod';
import { emailConfigured, sendPasswordReset } from '@/lib/accounts/email';
import { allow, bumpStat, createResetToken, getAccountByEmail, normalizeEmail } from '@/lib/accounts/store';
import { clientKey, json, sameOrigin } from '@/lib/accounts/session';

export const runtime = 'nodejs';

const Body = z.object({ email: z.string().trim().email().max(254) });

/**
 * Always answers the same way whether or not the email has an account, so
 * the form cannot be used to find out who has one.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  const okIp = await allow('forgot-ip', clientKey(request), 5, 3600);
  const okEmail = await allow('forgot-email', normalizeEmail(parsed.data.email), 3, 3600);
  if (!okIp || !okEmail) return json({ error: 'rate-limited' }, 429);
  if (!emailConfigured()) return json({ error: 'email-unavailable' }, 503);

  try {
    const account = await getAccountByEmail(parsed.data.email);
    if (account) {
      await sendPasswordReset(account.email, await createResetToken(account.id));
      await bumpStat('reset_requested');
    }
  } catch (err: any) {
    console.error('[account] forgot failed:', err?.message);
  }
  return json({ ok: true });
}
