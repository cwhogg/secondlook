import * as Sentry from '@sentry/nextjs';
import { requireAdmin } from '@/lib/admin/prod-runs';

export const dynamic = 'force-dynamic';

/**
 * Checks that server errors reach Sentry, and says so on the page. Open it
 * while signed in to /admin. It sends one test error and reports the answer
 * Sentry gave. Add ?throw=1 to throw an uncaught error instead (the page then
 * shows a browser error screen, and the result is only visible in Sentry).
 */
export async function GET(request: Request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const label = `Sentry test error (server) ${new Date().toISOString()}`;
  if (new URL(request.url).searchParams.get('throw') === '1') throw new Error(label);

  const text = (body: string, status = 200) =>
    new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

  const client = Sentry.getClient();
  if (!client) return text('Sentry is not set up on the server: no DSN was found when it started.\n', 500);

  // Sentry's answer to this one report: the HTTP status its intake returned.
  let eventId = '';
  let answered = false;
  let status: number | undefined;
  const stop = client.on('afterSendEvent', (event, response) => {
    if (event.event_id !== eventId) return;
    answered = true;
    status = response?.statusCode;
  });
  eventId = Sentry.captureException(new Error(label), { tags: { surface: 'sentry-test' } });
  const drained = await Sentry.flush(5000).catch(() => false);
  stop();

  if (answered && status !== undefined && status >= 200 && status < 300) {
    return text(`Sentry accepted the test report (status ${status}).\n\nLook under Issues in Sentry for:\n${label}\n\nReport id: ${eventId}\n`);
  }
  return text(
    `Sentry did NOT confirm the test report.\n\nAnswer received: ${answered ? `status ${status ?? 'none'}` : 'none'}\nSend queue emptied in time: ${drained ? 'yes' : 'no'}\nReport id: ${eventId}\n`,
    502,
  );
}
