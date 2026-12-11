/**
 * Cron (daily): tell Bing and the other IndexNow engines about pages that are
 * new or changed since the last run. See lib/indexnow.ts. Auth as the other
 * cron routes: Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`.
 */
import { Redis } from '@upstash/redis';
import { INDEXNOW_SITE, pendingEntries, submitToIndexNow, type IndexNowEntry } from '@/lib/indexnow';
import { getAllContent } from '@/lib/content';
import { requireAdmin } from '@/lib/admin/prod-runs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const KEY_SENT = 'indexnow:sent';

/** Pages that are not content files. Bump the date when one of them changes, and it is sent again. */
const STATIC_PAGES_UPDATED = '2026-12-11';
const STATIC_PAGES = ['/', '/faq', '/blog', '/how-it-works', '/methodology', '/compare', '/about'];

/** Every public page with the day it last changed. */
function indexNowEntries(): IndexNowEntry[] {
  const pages = STATIC_PAGES.map((p) => ({ url: `${INDEXNOW_SITE}${p === '/' ? '' : p}`, day: STATIC_PAGES_UPDATED }));
  const posts = getAllContent().map((piece) => ({ url: `${INDEXNOW_SITE}/blog/${piece.slug}`, day: piece.lastModified.slice(0, 10) }));
  return [...pages, ...posts].map(({ url, day }) => ({ url, marker: `${url}|${day}` }));
}


function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET || process.env.cron_secret;
  if (secret && (request.headers.get('authorization') || '') === `Bearer ${secret}`) return true;
  return requireAdmin(request) === null;
}

export async function GET(request: Request) {
  if (!authorized(request)) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  // Without the store there is no record of what was sent, and every page would go out every day.
  if (!url || !token) return Response.json({ ok: false, error: 'store not configured' }, { status: 500 });
  const redis = new Redis({ url, token });

  const sent = ((await redis.smembers(KEY_SENT)) || []) as string[];
  const pending = pendingEntries(indexNowEntries(), sent);
  if (pending.length === 0) return Response.json({ ok: true, submitted: 0 });

  const status = await submitToIndexNow(pending.map((e) => e.url));
  if (status !== 200 && status !== 202) {
    console.error(`[indexnow] rejected with status ${status} for ${pending.length} page(s)`);
    return Response.json({ ok: false, status, pending: pending.length }, { status: 502 });
  }
  await redis.sadd(KEY_SENT, pending[0].marker, ...pending.slice(1).map((e) => e.marker));
  console.log(`[indexnow] submitted ${pending.length} page(s)`);
  return Response.json({ ok: true, submitted: pending.length });
}
