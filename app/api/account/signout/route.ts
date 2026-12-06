import { deleteSession } from '@/lib/accounts/store';
import { SESSION_COOKIE, clearedSessionCookie, json, readCookie, sameOrigin } from '@/lib/accounts/session';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await deleteSession(token).catch(() => {});
  return json({ ok: true }, 200, { 'Set-Cookie': clearedSessionCookie() });
}
