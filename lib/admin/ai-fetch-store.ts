// Daily counters of page fetches by AI assistants and crawlers
// (lib/admin/ai-agents.ts says who counts). One hash per day,
// `aifetch:<YYYY-MM-DD>`, field "<agent>|<path>", kept 100 days. Only the
// reader's name and the page are stored: no IP address, no full User-Agent.
// Written from middleware (edge), read by /api/admin/ai-fetches.
import { Redis } from '@upstash/redis';
import { fetchField, summarizeAiFetches, type AiFetchSummary } from './ai-agents';

const KEY = (day: string) => `aifetch:${day}`;
const TTL_SECONDS = 60 * 60 * 24 * 100;

let cached: Redis | null = null;
function getRedis(): Redis | null {
  if (cached) return cached;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  cached = new Redis({ url, token });
  return cached;
}

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Count one fetch. Never throws: counting must not affect the page being served. */
export async function recordAiFetch(agent: string, pathname: string, nowMs = Date.now()): Promise<void> {
  try {
    const redis = getRedis();
    if (!redis) return;
    const key = KEY(dayOf(nowMs));
    const pipe = redis.pipeline();
    pipe.hincrby(key, fetchField(agent, pathname), 1);
    pipe.expire(key, TTL_SECONDS);
    await pipe.exec();
  } catch {
    /* best effort */
  }
}

/** The last `days` days of counters, rolled up for the admin tables. */
export async function readAiFetches(days = 30, nowMs = Date.now()): Promise<AiFetchSummary> {
  const redis = getRedis();
  if (!redis) return summarizeAiFetches({});
  const wanted = Array.from({ length: days }, (_, i) => dayOf(nowMs - i * 86_400_000));
  const pipe = redis.pipeline();
  for (const day of wanted) pipe.hgetall(KEY(day));
  const rows = (await pipe.exec()) as Array<Record<string, number> | null>;
  return summarizeAiFetches(Object.fromEntries(wanted.map((day, i) => [day, rows[i]])));
}
