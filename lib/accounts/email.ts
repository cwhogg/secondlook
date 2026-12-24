/**
 * Transactional email through Resend (https://resend.com/docs/api-reference/emails/send-email).
 * Needs RESEND_API_KEY, and EMAIL_FROM set to an address on a domain
 * verified in Resend. Without the key nothing is sent and `false` is
 * returned, so callers can say so instead of pretending.
 */
import { fetchWithResilience } from '../llm-retry';

const DEFAULT_FROM = 'SecondLook <account@secondlookdx.com>';

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.secondlookdx.com').replace(/\/$/, '');
}

async function send(to: string, subject: string, text: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.warn('[email] RESEND_API_KEY not set; not sending:', subject);
    return false;
  }
  try {
    const res = await fetchWithResilience(
      'https://api.resend.com/emails',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.EMAIL_FROM || DEFAULT_FROM, to: [to], subject, text }),
      },
      { timeoutMs: 15_000, maxRetries: 2, label: 'resend' },
    );
    if (!res.ok) {
      console.error('[email] send failed:', res.status, (await res.text().catch(() => '')).slice(0, 200));
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('[email] send threw:', err?.message);
    return false;
  }
}

/**
 * An operational alert to the site owner, at the address in ALERT_EMAIL.
 * Returns false when no address or no Resend key is set.
 */
export function sendOwnerAlert(subject: string, text: string): Promise<boolean> {
  const to = process.env.ALERT_EMAIL;
  if (!to) {
    console.warn('[email] ALERT_EMAIL not set; not sending:', subject);
    return Promise.resolve(false);
  }
  return send(to, subject, text);
}

export function sendPasswordReset(to: string, token: string): Promise<boolean> {
  const link = `${siteUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  return send(
    to,
    'Reset your SecondLook password',
    [
      'Someone asked to reset the password for the SecondLook account with this email address.',
      '',
      `Choose a new password here (the link works once, for one hour):`,
      link,
      '',
      'If this was not you, ignore this email. Your password has not changed.',
    ].join('\n'),
  );
}

export function sendInactivityNotice(to: string, deleteOn: string): Promise<boolean> {
  return send(
    to,
    'Your SecondLook account will be deleted soon',
    [
      'You have not signed in to SecondLook for almost twelve months.',
      '',
      `To keep your saved case and reports, sign in before ${deleteOn}: ${siteUrl()}/sign-in`,
      '',
      'If you do nothing, the account and everything saved in it will be deleted on that date, as our privacy policy describes.',
    ].join('\n'),
  );
}
