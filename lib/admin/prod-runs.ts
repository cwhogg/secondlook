/**
 * Production-run capture: persist every successful /analyze-patient-v2
 * invocation (patient case + full analysis) so the /admin/runs page can
 * surface a summary table + click into a saved report.
 *
 * Storage layout (Upstash KV, same connection as the testing framework):
 *   pr:<id>     — JSON-serialized ProdRunRecord (full case + analysis, ~100KB+)
 *   prs:<id>    — JSON-serialized ProdRunSummary (lightweight, ~few hundred bytes)
 *   pr:index    — sorted set, score = createdAt ms, member = id (for newest-first listing)
 *
 * The list view reads ONLY the prs:<id> summary keys — hydrating 100 full
 * pr:<id> records in a single mget exceeds Upstash's 10MB per-request cap.
 * The full pr:<id> record is fetched on demand by the detail page.
 *
 * TTL: each pr:<id> key gets a 90-day expiry; the sorted set is pruned
 * lazily on list (entries with no surviving key are dropped). Free-tier
 * Upstash holds ~5K records at typical analysis size.
 *
 * Privacy posture: this module captures the FULL patient case (including
 * chief-complaint narrative) and the FULL analysis result. Per user
 * decision, full IP is also captured. Beta-only. If this stack ships to
 * production with real GDPR exposure, revisit the trim/hash logic here.
 */
import { Redis } from '@upstash/redis';
import { timingSafeEqual } from 'crypto';
import type { PatientCase, AnalysisResult } from '../types';
import { addRunToAccount, getRunClaim } from '../accounts/store';
import { deleteIntegrativeRun, persistIntegrativeRun } from './integrative-runs';
import { sourceLabel, type VisitSource } from './visit-source';

const KEY_INDEX = 'pr:index';
const KEY_PREFIX = 'pr:';
const KEY_SUMMARY_PREFIX = 'prs:';
const TTL_SECONDS = 60 * 60 * 24 * 90; // 90 days

let cachedRedis: Redis | null = null;
function getRedis(): Redis | null {
  if (cachedRedis) return cachedRedis;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  cachedRedis = new Redis({ url, token });
  return cachedRedis;
}

const runKey = (id: string) => `${KEY_PREFIX}${id}`;
const summaryKey = (id: string) => `${KEY_SUMMARY_PREFIX}${id}`;

/**
 * Where and how a request was made, taken from the request headers. The
 * location is Vercel's estimate from the IP address (approximate, city-level
 * at best); no outside lookup is made. Owner's decision 2026-12-06: keep
 * everything available.
 */
export interface RequestInfo {
  country?: string; // ISO code, e.g. "SA"
  region?: string; // region or state code within the country
  city?: string;
  continent?: string;
  postalCode?: string;
  latitude?: string;
  longitude?: string;
  timezone?: string;
  /** Number of the network (autonomous system) the request came from. */
  network?: string;
  /** The browser's preferred languages (Accept-Language). */
  language?: string;
  /**
   * The Referer header of the analysis request itself. Always empty in
   * practice (the site sends no referrer) and never the outside site: use
   * `source` for where the visitor came from.
   */
  referer?: string;
  /** Where the visitor first came from, sent by the browser with the request. Absent on runs saved before 2026-12-10. */
  source?: VisitSource;
  /** Operating system and device type reported by the browser. */
  platform?: string;
  mobile?: boolean;
}

export function extractRequestInfo(headers: Headers, source?: VisitSource): RequestInfo | undefined {
  const get = (name: string, max = 120) => {
    const v = headers.get(name);
    if (!v) return undefined;
    let out = v;
    try {
      out = decodeURIComponent(v); // Vercel URL-encodes city names
    } catch {
      /* keep as sent */
    }
    return out.slice(0, max);
  };
  let referer = get('referer', 300);
  if (referer) {
    try {
      const u = new URL(referer);
      referer = `${u.origin}${u.pathname}`;
    } catch {
      referer = undefined;
    }
  }
  const mobile = headers.get('sec-ch-ua-mobile');
  const info: RequestInfo = {
    country: get('x-vercel-ip-country'),
    region: get('x-vercel-ip-country-region'),
    city: get('x-vercel-ip-city'),
    continent: get('x-vercel-ip-continent'),
    postalCode: get('x-vercel-ip-postal-code'),
    latitude: get('x-vercel-ip-latitude'),
    longitude: get('x-vercel-ip-longitude'),
    timezone: get('x-vercel-ip-timezone'),
    network: get('x-vercel-ip-as-number'),
    language: get('accept-language'),
    referer,
    platform: get('sec-ch-ua-platform')?.replace(/"/g, ''),
    ...(mobile ? { mobile: mobile === '?1' } : {}),
    source,
  };
  const kept = Object.fromEntries(Object.entries(info).filter(([, v]) => v !== undefined && v !== ''));
  return Object.keys(kept).length ? (kept as RequestInfo) : undefined;
}

/** "Riyadh, 01, SA" from whatever parts are known. */
export function placeLabel(info: RequestInfo | undefined): string | null {
  if (!info) return null;
  const parts = [info.city, info.region, info.country].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

/** Addresses that mean "this computer": a run from one was made by a local copy of the site. */
const LOOPBACK = new Set(['::1', '127.0.0.1', '::ffff:127.0.0.1', 'localhost']);

/**
 * Whether a saved run is a test and not a visitor's. True when it was marked
 * so when saved (a benchmark batch, or a copy of the site that is not the
 * live one), when it came from this computer's own address, or when it came
 * from one of the owner's addresses (EXCLUDED_IPS, the same list the visit
 * tracker uses). Test runs are left out of the admin list and of the figures
 * sent to the owner's dashboard unless asked for.
 */
export function isTestRun(run: { ip?: string | null; test?: boolean }): boolean {
  if (run.test) return true;
  const ip = (run.ip || '').trim();
  if (!ip) return false;
  if (LOOPBACK.has(ip)) return true;
  return (process.env.EXCLUDED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean).includes(ip);
}

export interface ProdRunRecord {
  id: string;
  createdAt: string; // ISO
  ip: string | null;
  /** Set when saved by a benchmark batch or by a copy of the site that is not the live one. See isTestRun. */
  test?: boolean;
  userAgent: string | null;
  /** Location and browser details of the request that started the run. Absent on runs saved before 2026-12-06. */
  client?: RequestInfo;
  durationMs: number;
  /**
   * Set when the run belongs to an account. Such a run has no expiry: it is
   * kept until the person deletes it or their account (see lib/accounts/).
   */
  accountId?: string;
  /** Integrative-perspective reports made from this run (int:<id>), oldest first. */
  integrativeIds?: string[];
  patientCase: PatientCase;
  analysisResult: AnalysisResult;
  /**
   * What changed when the visitor answered the clarifying questions.
   * `analysisResult` always stays the pipeline's first pass (that is what
   * benchmarks and replays compare); the re-ranked list lives here.
   */
  refinedResult?: {
    differentialDiagnoses: AnalysisResult['differentialDiagnoses'];
    overallAssessment?: string;
    answers: unknown[];
    deltas: unknown[];
    refinedAt: string;
    /** The common-explanations block gated against the refined ranking (absent = none shown). */
    commonExplanations?: AnalysisResult['commonExplanations'];
  };
  // Denormalized fields for the list view so we don't have to hydrate the
  // full analysisResult to render a row.
  summary: {
    age: string | null;
    sex: string | null;
    symptomCount: number;
    top1Diagnosis: string | null;
    top1Confidence: number | null;
    top1EvidenceScore: number | null;
    top1EvaluationType: 'criteria-grounded' | 'reasoning-evaluated' | null;
    diagnosisCount: number;
    refined: boolean;
  };
}

export interface ProdRunSummary {
  id: string;
  createdAt: string;
  ip: string | null;
  /** True for a test run (isTestRun). Older summaries lack it and are judged by their address when listed. */
  test?: boolean;
  /** "City, region, country" of the request, when known. */
  place?: string;
  /** Where the visitor came from, as one line (sourceLabel). Absent when not recorded. */
  source?: string;
  accountId?: string;
  /** The newest integrative report made from this run, if any. */
  integrativeId?: string;
  summary: ProdRunRecord['summary'];
}

export function summarizeAnalysis(
  patientCase: PatientCase,
  analysisResult: AnalysisResult,
): ProdRunRecord['summary'] {
  const top = analysisResult.differentialDiagnoses?.[0];
  return {
    age: patientCase.demographics?.age ?? null,
    sex: patientCase.demographics?.sex ?? null,
    symptomCount: patientCase.symptoms?.length ?? 0,
    top1Diagnosis: top?.diagnosis ?? null,
    top1Confidence: typeof top?.confidenceScore === 'number' ? top.confidenceScore : null,
    top1EvidenceScore: typeof top?.evidenceScore === 'number' ? top.evidenceScore : null,
    top1EvaluationType: (top?.evaluationType as any) ?? null,
    diagnosisCount: analysisResult.differentialDiagnoses?.length ?? 0,
    refined: !!(analysisResult as any).refinement,
  };
}

/**
 * Project a full record down to the lightweight summary view stored in the
 * prs:<id> key and returned by listProdRuns().
 */
function toSummary(record: ProdRunRecord): ProdRunSummary {
  return {
    id: record.id,
    createdAt: record.createdAt,
    ip: record.ip,
    ...(isTestRun(record) ? { test: true } : {}),
    ...(placeLabel(record.client) ? { place: placeLabel(record.client)! } : {}),
    ...(sourceLabel(record.client?.source) ? { source: sourceLabel(record.client?.source)! } : {}),
    ...(record.accountId ? { accountId: record.accountId } : {}),
    ...(record.integrativeIds?.length ? { integrativeId: record.integrativeIds[record.integrativeIds.length - 1] } : {}),
    summary: record.summary,
  };
}

/**
 * Strip the per-call LLM log from analysisResult before persistence. When
 * LOG_LLM_CALLS=1 is set on the deployment, pipelineMetadata.llmCalls[]
 * carries the full system prompt + user prompt + raw response + structured
 * output for every LLM call — easily 500KB–2MB per call, with 10+ calls
 * per analysis. A single record can exceed Upstash's per-value cap
 * (1MB free tier, 10MB pay-as-you-go), silently dropping the SET. The
 * full LLM trace is still available in Vercel function logs by request
 * ID if needed.
 */
function trimForStorage(analysisResult: AnalysisResult): AnalysisResult {
  const md = (analysisResult as any).pipelineMetadata;
  if (!md || !md.llmCalls || !Array.isArray(md.llmCalls) || md.llmCalls.length === 0) {
    return analysisResult;
  }
  return {
    ...analysisResult,
    pipelineMetadata: {
      ...md,
      llmCalls: [],
      llmCallsOmitted: md.llmCalls.length,
    },
  } as AnalysisResult;
}

/**
 * Run a storage write up to three times. A single failed request to the
 * store (timeout, brief outage) would otherwise lose the visitor's report:
 * they would still see it in the open tab, but it could not be reopened.
 */
async function withRetry<T>(label: string, write: () => Promise<T>): Promise<T> {
  const delays = [400, 1500];
  for (let attempt = 0; ; attempt++) {
    try {
      return await write();
    } catch (err: any) {
      if (attempt >= delays.length) throw err;
      console.warn(`[prod-runs] ${label} failed (attempt ${attempt + 1}), retrying:`, err?.message);
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
}

/**
 * Persist one analysis run. Each write is retried; if it still fails the
 * error is logged and swallowed so it never breaks the user's analysis
 * response.
 */
export async function saveProdRun(record: ProdRunRecord): Promise<boolean> {
  const redis = getRedis();
  if (!redis) {
    console.warn('[prod-runs] KV not configured; skipping save for', record.id);
    return false;
  }
  try {
    // A visitor who created a login while this run was in flight left a
    // claim; the run is then saved to their account, without an expiry.
    const claimedBy = record.accountId || (await getRunClaim(record.id).catch(() => null)) || undefined;
    const trimmed: ProdRunRecord = {
      ...record,
      ...(claimedBy ? { accountId: claimedBy } : {}),
      analysisResult: trimForStorage(record.analysisResult),
    };
    const expiry = claimedBy ? {} : { ex: TTL_SECONDS };
    const payload = JSON.stringify(trimmed);
    const score = Date.parse(record.createdAt) || Date.now();
    // Log payload size so we can see in Vercel logs when records get
    // close to the per-value cap. Upstash silently rejects writes above
    // ~1MB on free tier / ~10MB on pay-as-you-go.
    console.log(
      `[prod-runs] saving ${record.id} — payload ${(payload.length / 1024).toFixed(1)} KB`,
    );
    // Write the full record + lightweight summary (both with TTL), then add
    // to the index. Index entries for already-expired records are dropped on
    // list(). The summary key is what the list view reads — see header note.
    await withRetry(`save ${record.id}`, () =>
      redis.set(runKey(record.id), payload, expiry),
    );
    await withRetry(`summary ${record.id}`, () =>
      redis.set(summaryKey(record.id), JSON.stringify(toSummary(trimmed)), expiry),
    );
    await withRetry(`index ${record.id}`, () =>
      redis.zadd(KEY_INDEX, { score, member: record.id }),
    );
    if (claimedBy) await addRunToAccount(claimedBy, record.id, record.createdAt);
    console.log(`[prod-runs] saved ${record.id}`);
    return true;
  } catch (err: any) {
    console.error('[prod-runs] save failed for', record.id, err?.message);
    return false;
  }
}

/**
 * Attach the refined ranking to an already-saved run. Best-effort, like
 * saveProdRun. Keeps the record's original expiry (the 90-day retention
 * window starts at the run, not at the refinement). Returns false when the
 * run is not found (expired, or KV not configured).
 */
export async function saveRefinement(
  id: string,
  refined: NonNullable<ProdRunRecord['refinedResult']>,
): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return false;
  try {
    const record = await getProdRun(id);
    if (!record) return false;
    const updated: ProdRunRecord = {
      ...record,
      refinedResult: refined,
      summary: { ...record.summary, refined: true },
    };
    await withRetry(`refinement ${id}`, () =>
      redis.set(runKey(id), JSON.stringify(updated), { keepTtl: true }),
    );
    await withRetry(`refinement summary ${id}`, () =>
      redis.set(summaryKey(id), JSON.stringify(toSummary(updated)), { keepTtl: true }),
    );
    console.log(`[prod-runs] saved refinement for ${id}`);
    return true;
  } catch (err: any) {
    console.error('[prod-runs] refinement save failed for', id, err?.message);
    return false;
  }
}

/** The newest this many runs are considered when listing. */
const LIST_WINDOW = 3000;

/**
 * List the most recent runs. Returns the summary view only — clients
 * fetch the full record via getProdRun() on demand.
 *
 * Test runs (isTestRun) are left out unless `includeTests` is set. `total`
 * counts the runs of the kind listed; `tests` counts the test runs found,
 * whether or not they are listed.
 */
export async function listProdRuns(
  limit: number = 50,
  offset: number = 0,
  opts: { includeTests?: boolean } = {},
): Promise<{ runs: ProdRunSummary[]; total: number; tests: number }> {
  const redis = getRedis();
  if (!redis) return { runs: [], total: 0, tests: 0 };
  // Every id in the window is read, not one page: test runs can outnumber
  // real ones many times over, so a page taken before filtering could be
  // almost empty. Summaries are a few hundred bytes each.
  const ids = (await redis.zrange<string[]>(KEY_INDEX, 0, LIST_WINDOW - 1, { rev: true })) || [];
  if (ids.length === 0) return { runs: [], total: 0, tests: 0 };

  // Read the lightweight summary keys only — NOT the full pr:<id> records.
  // A single mget of 100 full records (~100KB+ each) blows past Upstash's
  // 10MB per-request cap; summaries are a few hundred bytes each.
  const rawSummaries: (string | null)[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    rawSummaries.push(...(await redis.mget<(string | null)[]>(...ids.slice(i, i + 200).map(summaryKey))));
  }

  // Build the result positionally so newest-first order from the index is
  // preserved even after lazy backfill of any missing summaries.
  const out: (ProdRunSummary | null)[] = new Array(ids.length).fill(null);
  const expired: string[] = [];
  const missingIdx: number[] = [];
  for (let i = 0; i < ids.length; i++) {
    const r = rawSummaries[i];
    if (!r) {
      missingIdx.push(i);
      continue;
    }
    try {
      out[i] = typeof r === 'string' ? JSON.parse(r) : (r as any);
    } catch (err: any) {
      console.warn('[prod-runs] failed to parse summary for', ids[i], err?.message);
      missingIdx.push(i);
    }
  }

  // Lazy self-heal: any id with no summary key (e.g. pre-dating the summary
  // layout, or a partial backfill) is hydrated from its full record one at a
  // time — single GETs stay well under the request cap — and the summary key
  // is written so subsequent listings are fast. A missing full record means
  // it expired; prune it from the index.
  for (const i of missingIdx) {
    const id = ids[i];
    const full = await getProdRun(id);
    if (!full) {
      expired.push(id);
      continue;
    }
    const summary = toSummary(full);
    const ttl = await redis.ttl(runKey(id));
    redis
      .set(
        summaryKey(id),
        JSON.stringify(summary),
        // -1 = no expiry (an account's run): keep it that way.
        ttl === -1 ? {} : { ex: typeof ttl === 'number' && ttl > 0 ? ttl : TTL_SECONDS },
      )
      .catch(() => {});
    out[i] = summary;
  }

  if (expired.length > 0) {
    // Best-effort prune. Don't await — the next listing also self-heals.
    redis.zrem(KEY_INDEX, ...expired).catch(() => {});
  }
  const found = out.filter((x): x is ProdRunSummary => x !== null).map((r) => (isTestRun(r) ? { ...r, test: true } : r));
  const tests = found.filter((r) => r.test).length;
  const listed = opts.includeTests ? found : found.filter((r) => !r.test);
  const start = Math.max(0, offset);
  return { runs: listed.slice(start, start + Math.max(1, limit)), total: listed.length, tests };
}

/**
 * Fetch the full record for the detail page.
 */
export async function getProdRun(id: string): Promise<ProdRunRecord | null> {
  const redis = getRedis();
  if (!redis) return null;
  const raw = await redis.get<string>(runKey(id));
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : (raw as any);
  } catch {
    return null;
  }
}

/** Summaries for a known list of run ids, in the same order; ids with no saved summary are skipped. */
export async function getProdRunSummaries(ids: string[]): Promise<ProdRunSummary[]> {
  const redis = getRedis();
  if (!redis || ids.length === 0) return [];
  const raw = await redis.mget<(string | null)[]>(...ids.map(summaryKey));
  const out: ProdRunSummary[] = [];
  raw.forEach((r) => {
    if (!r) return;
    try {
      out.push(typeof r === 'string' ? JSON.parse(r) : (r as any));
    } catch {
      /* skip an unreadable summary */
    }
  });
  return out;
}

/**
 * Give a saved run to an account and remove its expiry. Returns
 * 'attached', 'not-found' (not saved yet, or expired) or 'taken' (it
 * already belongs to a different account).
 */
export async function attachRunToAccount(
  id: string,
  accountId: string,
): Promise<'attached' | 'not-found' | 'taken'> {
  const redis = getRedis();
  if (!redis) return 'not-found';
  const record = await getProdRun(id);
  if (!record) return 'not-found';
  if (record.accountId && record.accountId !== accountId) return 'taken';
  if (!record.accountId) {
    const updated: ProdRunRecord = { ...record, accountId };
    // SET without an expiry also clears the 90-day one.
    await withRetry(`attach ${id}`, () => redis.set(runKey(id), JSON.stringify(updated)));
    await withRetry(`attach summary ${id}`, () =>
      redis.set(summaryKey(id), JSON.stringify(toSummary(updated))),
    );
  }
  // Integrative reports made from this run are kept with it.
  for (const intId of record.integrativeIds || []) await persistIntegrativeRun(intId).catch(() => {});
  await addRunToAccount(accountId, id, record.createdAt);
  return 'attached';
}

/**
 * Record that an integrative report was made from a clinical run, so it can
 * be found again from the run (results pages, My reports, export) and is
 * kept or deleted together with it.
 */
export async function linkIntegrativeToRun(clinicalRequestId: string, integrativeId: string): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  const record = await getProdRun(clinicalRequestId);
  if (!record || record.integrativeIds?.includes(integrativeId)) return;
  const updated: ProdRunRecord = { ...record, integrativeIds: [...(record.integrativeIds || []), integrativeId] };
  await withRetry(`link integrative ${clinicalRequestId}`, () =>
    redis.set(runKey(clinicalRequestId), JSON.stringify(updated), { keepTtl: true }),
  );
  await withRetry(`link integrative summary ${clinicalRequestId}`, () =>
    redis.set(summaryKey(clinicalRequestId), JSON.stringify(toSummary(updated)), { keepTtl: true }),
  );
  // A run that belongs to an account has no expiry; neither does its integrative report.
  if (record.accountId) await persistIntegrativeRun(integrativeId).catch(() => {});
}

/** Permanently remove a saved run (account deletion, or a person deleting one report). */
export async function deleteProdRun(id: string): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  const record = await getProdRun(id);
  for (const intId of record?.integrativeIds || []) await deleteIntegrativeRun(intId).catch(() => {});
  await redis.del(runKey(id), summaryKey(id));
  await redis.zrem(KEY_INDEX, id);
}

/**
 * Extract the client IP from a Next.js Request. Order:
 *   x-forwarded-for (first hop) → x-real-ip → x-vercel-forwarded-for → null
 */
export function extractIp(headers: Headers): string | null {
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return (
    headers.get('x-real-ip') ||
    headers.get('x-vercel-forwarded-for') ||
    headers.get('cf-connecting-ip') ||
    null
  );
}

/**
 * Shared admin auth guard. Returns null if authorized, or a Response with
 * 401/403 if not. The password is read from the same TESTING_PASSWORD env
 * var that the testing/eval/runs admin pages use — one shared admin password
 * across all admin endpoints.
 *
 * Two credential sources, in order:
 *   1. `x-admin-password` header — used by scripts and CLI tooling.
 *   2. `sl_admin_session` cookie — set by /api/admin/login, auto-attached
 *      by the browser on subsequent admin API calls.
 *
 * Query-string passwords are intentionally NOT accepted: they leak via
 * Vercel logs, browser history, referrer headers, and screenshots.
 * Comparison is constant-time to avoid a timing side-channel.
 */
export function requireAdmin(request: Request): Response | null {
  const expected = process.env.TESTING_PASSWORD;
  if (!expected) return null; // unset = open (dev mode)

  let provided: string | null = request.headers.get('x-admin-password');
  if (!provided) {
    const cookieHeader = request.headers.get('cookie');
    if (cookieHeader) {
      // Browsers serialize cookies as "k=v; k=v; ...". Find ours
      // without pulling in a cookie-parser dep.
      for (const part of cookieHeader.split(';')) {
        const trimmed = part.trim();
        if (trimmed.startsWith('sl_admin_session=')) {
          provided = decodeURIComponent(trimmed.slice('sl_admin_session='.length));
          break;
        }
      }
    }
  }

  if (!provided) {
    return new Response(JSON.stringify({ error: 'password required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return new Response(JSON.stringify({ error: 'invalid password' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return null;
}
