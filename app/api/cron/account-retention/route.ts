/**
 * Daily: accounts nobody has signed in to for 12 months are deleted with
 * everything saved in them, as the privacy policy states. A notice is
 * emailed about 30 days before. An account is only deleted after a notice
 * was sent at least 25 days earlier, so if email is not working nothing is
 * deleted unannounced.
 *
 * Auth: Vercel Cron's `Authorization: Bearer <CRON_SECRET>`, or the admin
 * password (open when neither is configured, i.e. local dev).
 */
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/prod-runs';
import { deleteAccountAndData } from '@/lib/accounts/delete';
import { sendInactivityNotice } from '@/lib/accounts/email';
import { INACTIVE_DELETE_DAYS, INACTIVE_WARN_DAYS, getAccount, listAccountIds, saveAccount } from '@/lib/accounts/store';

export const runtime = 'nodejs';
export const maxDuration = 60;

const DAY = 86_400_000;
const MIN_NOTICE_DAYS = 25;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET || process.env.cron_secret;
  if (secret && (request.headers.get('authorization') || '') === `Bearer ${secret}`) return true;
  return requireAdmin(request) === null;
}

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const now = Date.now();
  let warned = 0;
  let deleted = 0;
  let checked = 0;
  for (const id of await listAccountIds()) {
    const account = await getAccount(id);
    if (!account) continue;
    checked++;
    const idleDays = (now - Date.parse(account.lastSeenAt)) / DAY;
    if (idleDays < INACTIVE_WARN_DAYS) continue;
    const warnedDaysAgo = account.inactivityWarnedAt ? (now - Date.parse(account.inactivityWarnedAt)) / DAY : null;
    if (idleDays >= INACTIVE_DELETE_DAYS && warnedDaysAgo !== null && warnedDaysAgo >= MIN_NOTICE_DAYS) {
      await deleteAccountAndData(account);
      deleted++;
    } else if (warnedDaysAgo === null) {
      const deleteOn = new Date(Math.max(now + 30 * DAY, Date.parse(account.lastSeenAt) + INACTIVE_DELETE_DAYS * DAY));
      const sent = await sendInactivityNotice(
        account.email,
        deleteOn.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
      );
      if (sent) {
        account.inactivityWarnedAt = new Date().toISOString();
        await saveAccount(account);
        warned++;
      }
    }
  }
  return NextResponse.json({ ok: true, checked, warned, deleted });
}
