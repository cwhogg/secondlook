import { requireAdmin } from '@/lib/admin/prod-runs';

export const dynamic = 'force-dynamic';

/**
 * Throws on purpose, to check that server errors reach Sentry. Open it while
 * signed in to /admin: the page shows an error, and "Sentry test error
 * (server)" should appear in the Sentry dashboard within a minute.
 */
export async function GET(request: Request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  throw new Error(`Sentry test error (server) ${new Date().toISOString()}`);
}
