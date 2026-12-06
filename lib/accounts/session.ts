/** Sign-in session: an httpOnly cookie holding a random token (stored hashed, see store.ts). */
import { randomUUID } from 'crypto';
import type { AccountRecord, AccountRunSummary, AccountView } from '../types/account';
import { extractIp, getProdRunSummaries } from '../admin/prod-runs';
import {
  SESSION_TTL_SECONDS,
  bumpStat,
  getSessionAccount,
  logAccountEvent,
  touchAccount,
} from './store';

export const SESSION_COOKIE = 'sl_session';
/** Bump when the consent or policy text changes in a way people must agree to again. */
export const CONSENT_VERSION = '2026-12-accounts-assistant-1';

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function cookie(value: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
export const sessionCookie = (token: string) => cookie(token, SESSION_TTL_SECONDS);
export const clearedSessionCookie = () => cookie('', 0);

/**
 * The signed-in account for this request, or null. Also records the visit
 * (last seen, active day) so retention and the inactivity rule are based
 * on real use.
 */
export async function currentAccount(request: Request): Promise<AccountRecord | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const account = await getSessionAccount(token);
  if (!account) return null;
  try {
    if ((await touchAccount(account)) && account.activeDays.length > 1) {
      await bumpStat('return_visit');
      await logAccountEvent(account.id, 'return_visit');
    }
  } catch {
    /* tracking never blocks the visitor */
  }
  return account;
}

/**
 * Cookie-authenticated POSTs must come from our own pages. SameSite=Lax
 * already keeps the cookie off cross-site POSTs; this is a second check.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true; // same-origin navigations and server-to-server calls omit it
  try {
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export const clientKey = (request: Request) => extractIp(request.headers) || 'unknown';

export async function toAccountView(account: AccountRecord): Promise<AccountView> {
  const summaries = await getProdRunSummaries(account.runIds);
  const runs: AccountRunSummary[] = summaries.map((s) => ({
    id: s.id,
    createdAt: s.createdAt,
    top1Diagnosis: s.summary?.top1Diagnosis ?? null,
    refined: !!s.summary?.refined,
    ...(s.integrativeId ? { integrativeId: s.integrativeId } : {}),
  }));
  return { email: account.email, createdAt: account.createdAt, runs, intake: account.intake };
}

export function json(body: Record<string, unknown>, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ requestId: `req_${randomUUID()}`, ...body }), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}
