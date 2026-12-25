import { NextResponse } from "next/server"
import { Redis } from "@upstash/redis"
import type { TestCase } from "@/lib/types/admin"
import { requireAdmin } from "@/lib/admin/prod-runs"

// Corpus has grown past 3,000 cases; loading all of them via batched MGET
// (8-per-batch to stay under Upstash's 10 MB response cap) exceeds the
// 10-second default Vercel function timeout under load. Bump to 60s.
export const maxDuration = 60

// ===== Storage layout =====
// Each TestCase is stored at its own Redis key (`tc:<id>`) and indexed in a
// single sorted set (`tc:index`, score = createdAt ms). Per-key writes are
// atomic, so the read-merge-write race that plagued the Vercel Blob backend
// is gone: concurrent saves no longer overwrite each other's progress.
//
// Beside each case sits a slim copy (`tcs:<id>`): the case as the list returns it, without the
// prompts, lookup logs and per-diagnosis evidence (see stripHeavyFields). The list reads only
// these. Added 2026-12-25: a v31 case is about 1 MB, so listing 100 meant reading 100 MB to
// return 2 MB, which took ten seconds a page and crossed the store's 10 MB limit per request.
// The slim copy is written with every save and removed with every delete; a case saved before
// that gets its copy the first time the list meets it. If stripHeavyFields changes what it
// keeps, change the prefix below so the copies are rebuilt.
const KEY_INDEX = "tc:index"
const KEY_PREFIX = "tc:"
const SUMMARY_PREFIX = "tcs:"
const caseKey = (id: string) => `${KEY_PREFIX}${id}`
const summaryKey = (id: string) => `${SUMMARY_PREFIX}${id}`

let cachedRedis: Redis | null = null
function getRedis(): Redis | null {
  if (cachedRedis) return cachedRedis
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) return null
  cachedRedis = new Redis({ url, token })
  return cachedRedis
}

function createdAtScore(tc: TestCase): number {
  const t = Date.parse(tc.createdAt)
  return Number.isFinite(t) ? t : Date.now()
}

// Upstash's REST API caps each request/response at 10 MB (pay-as-you-go) or
// 1 MB (free). A single MGET of all 500+ cases blows past that — observed
// 24 MB for our current corpus. Batch the MGET into chunks small enough that
// no single response can exceed the cap even when individual cases are large.
//
// v17 cases carry full pipelineMetadata.llmCalls[] arrays (per-call system
// prompt, user prompt, raw response, structured output) which can be 500
// KB-1 MB each. 30-per-batch could exceed 30 MB and trip the 10 MB cap.
// Now 4: measured 2026-12-25, the newest v31 cases are about 1 MB each (largest 1.14 MB), so
// eight came to 8 MB a request, too close to the cap. Four is at most about 4.6 MB.
const MGET_BATCH = 4
// How many of those batches go to the store together (see loadAllTestCases). One: the
// store's plan allows 10 MB a request, and the store's client merges requests issued together.
const BATCHES_PER_REQUEST = 1

async function loadAllTestCases(
  redis: Redis,
  limit?: number | null,
  offset = 0,
): Promise<{ cases: TestCase[]; total: number }> {
  // Newest first — same ordering as the old Blob-backed implementation, which
  // unshifted new cases to the front of the array.
  const total = await redis.zcard(KEY_INDEX)
  const start = Math.max(0, offset)
  const stop = limit && limit > 0 ? start + limit - 1 : -1
  const ids = (await redis.zrange<string[]>(KEY_INDEX, start, stop, { rev: true })) || []
  if (ids.length === 0) return { cases: [], total }

  const batches: string[][] = []
  for (let i = 0; i < ids.length; i += MGET_BATCH) {
    batches.push(ids.slice(i, i + MGET_BATCH).map(caseKey))
  }
  // The store's client sends commands issued together as ONE request, so running every
  // batch at once undid the batching: on 2026-12-25 a page of 300 recent cases (v31 cases
  // carry full lookup logs, about 1 MB each) reached 110 MB against a 100 MB limit per
  // request, and the list failed. The first fix sent four batches of eight at a time (about 31 MB a
  // request), which no longer failed but crossed the plan's 10 MB limit on every page and set
  // off the provider's limit notices the same day. Batches now go one after another.
  const batchResults: Array<(TestCase | null)[] | null> = []
  for (let i = 0; i < batches.length; i += BATCHES_PER_REQUEST) {
    batchResults.push(
      ...(await Promise.all(
        batches.slice(i, i + BATCHES_PER_REQUEST).map((keys) => redis.mget<(TestCase | null)[]>(...keys))
      ))
    )
  }

  const out: TestCase[] = []
  for (const arr of batchResults) {
    if (!arr) continue
    for (const v of arr) {
      if (v && typeof v === "object") out.push(v as TestCase)
    }
  }
  return { cases: out, total }
}

// Strip the heavy llmCalls + pipelineProgressLog arrays from the list response
// by default. llmCalls can be 500 KB-1 MB each (system + user prompts + raw
// response text); v17+ cases carry ~11 of them. pipelineProgressLog grows
// linearly with stage events (50+ entries on full v17 runs). Together they
// account for most of the per-case payload; stripping both drops a 3k-case
// response from ~7 MB (over Vercel's 4.5 MB function response cap, returns
// 500) to well under cap. /eval and the testing UI don't need either; the
// deep-dive HTML script uses ?includeLlmCalls=1 to opt back in.
// Aggressive slim: strip per-hypothesis evidence/reasoning text and heavy
// metadata internals. /eval reads only diagnosis names, confidence scores, and
// the tieredGrading.entries — not the rich evidence payload. Profiling shows
// the average post-strip case was ~55 KB largely from supportingEvidence and
// clinicalReasoning under differentialDiagnoses; 3,289 cases × 55 KB = ~180 MB,
// over Vercel's response cap. Slimming drops the per-case median to ~3 KB.
const DIAGNOSIS_KEEP = new Set([
  "diagnosis", "confidenceScore", "evidenceScore", "rareDisease", "prevalence",
  "icd10Code", "knowledgeBaseMatch", "evaluationType", "sourceAgent",
  "specialty", "familyName", "syndromeOfMember",
])
function slimDiagnosis(d: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(d)) if (DIAGNOSIS_KEEP.has(k)) out[k] = d[k]
  return out
}

const PIPELINE_METADATA_STRIP = new Set([
  "llmCalls", "stages", "dedupStats", "retrievalScores", "critique",
  "specialistPool", "finalizerChanges",
])

const PIPELINE_RESULT_STRIP = new Set([
  "differentialClusters", "dataGaps", "recommendedTesting",
])

const TC_TOP_LEVEL_STRIP = new Set([
  "extractedSymptoms", "extractedExcludedFindings",
])

function stripHeavyFields(tc: TestCase): TestCase {
  const next: Record<string, unknown> = { ...tc }
  if (next.pipelineProgressLog) delete next.pipelineProgressLog
  for (const k of Object.keys(next)) {
    if (TC_TOP_LEVEL_STRIP.has(k)) delete next[k]
  }
  if (!next.pipelineResult) return next as unknown as TestCase

  const pr = next.pipelineResult as Record<string, unknown>
  const slimPr: Record<string, unknown> = {}
  for (const k of Object.keys(pr)) {
    if (PIPELINE_RESULT_STRIP.has(k)) continue
    slimPr[k] = pr[k]
  }

  if (Array.isArray(pr.differentialDiagnoses)) {
    slimPr.differentialDiagnoses = (pr.differentialDiagnoses as Record<string, unknown>[]).map(slimDiagnosis)
  }
  if (pr.pipelineMetadata) {
    const pm = pr.pipelineMetadata as Record<string, unknown>
    const slimPm: Record<string, unknown> = {}
    for (const k of Object.keys(pm)) if (!PIPELINE_METADATA_STRIP.has(k)) slimPm[k] = pm[k]
    slimPr.pipelineMetadata = slimPm
  }
  next.pipelineResult = slimPr
  return next as unknown as TestCase
}

// Slim copies read per request. One is 3 to 25 KB, so 50 stay near 1 MB.
const SUMMARY_BATCH = 50

/** One page of the list, from the slim copies. A case without one is read in full, slimmed, and given one. */
async function loadTestCaseSummaries(
  redis: Redis,
  limit: number,
  offset: number,
): Promise<{ cases: TestCase[]; total: number }> {
  const total = await redis.zcard(KEY_INDEX)
  const ids = (await redis.zrange<string[]>(KEY_INDEX, offset, offset + limit - 1, { rev: true })) || []
  if (ids.length === 0) return { cases: [], total }

  const out: (TestCase | null)[] = new Array(ids.length).fill(null)
  const missing: number[] = []
  for (let i = 0; i < ids.length; i += SUMMARY_BATCH) {
    const got = await redis.mget<(TestCase | null)[]>(...ids.slice(i, i + SUMMARY_BATCH).map(summaryKey))
    got.forEach((v, j) => {
      if (v && typeof v === "object") out[i + j] = v
      else missing.push(i + j)
    })
  }

  // Full records, a few at a time (they are up to about 1 MB each).
  for (let i = 0; i < missing.length; i += MGET_BATCH) {
    const idx = missing.slice(i, i + MGET_BATCH)
    const full = await redis.mget<(TestCase | null)[]>(...idx.map((n) => caseKey(ids[n])))
    const pipe = redis.pipeline()
    let writes = 0
    full.forEach((v, j) => {
      if (!v || typeof v !== "object") return
      const slim = stripHeavyFields(v)
      out[idx[j]] = slim
      pipe.set(summaryKey(ids[idx[j]]), slim)
      writes++
    })
    if (writes > 0) await pipe.exec()
  }
  return { cases: out.filter((c): c is TestCase => c !== null), total }
}

export async function GET(request: Request) {
  const redis = getRedis()
  if (!redis) return NextResponse.json({ testCases: [] })

  try {
    const url = new URL(request.url)
    const includeLlmCalls = url.searchParams.get("includeLlmCalls") === "1"
    const limitParam = url.searchParams.get("limit")
    const offsetParam = url.searchParams.get("offset")
    // Default page size: 100. Vercel caps function responses around 4.5 MB.
    // A case from v31 on is about 21 KB even after the slim above (it carries
    // each specialist's lookups), so 300 of them came to 4.5 MB on 2026-12-25
    // with only a third of the page being v31 cases. The admin pages ask for
    // 100 at a time (loadTestCases in components/testing-shared.tsx).
    const limit = limitParam
      ? Math.max(1, Math.min(5000, parseInt(limitParam, 10)))
      : 100
    const offset = offsetParam ? Math.max(0, parseInt(offsetParam, 10)) : 0
    const countOnly = url.searchParams.get("countOnly") === "1"

    // Cheap diagnostic: just count and exit
    if (countOnly) {
      const total = await redis.zcard(KEY_INDEX)
      return NextResponse.json({ count: total })
    }

    // The full records are read only when asked for (the deep-dive script).
    const { cases: testCases, total } = includeLlmCalls
      ? await loadAllTestCases(redis, limit, offset)
      : await loadTestCaseSummaries(redis, limit, offset)
    return NextResponse.json({
      testCases,
      pagination: { offset, limit, returned: testCases.length, total },
    })
  } catch (error) {
    console.error("Failed to load test cases from KV:", error)
    return NextResponse.json({ testCases: [] }, { status: 500 })
  }
}

export async function POST(request: Request) {
  // POST mutates (upsert + delete) the shared corpus. Read-side stays open
  // since test cases are synthetic (no PHI); write-side requires the same
  // TESTING_PASSWORD that gates the admin UI.
  const authFail = requireAdmin(request)
  if (authFail) return authFail

  const redis = getRedis()
  if (!redis) {
    return NextResponse.json(
      { error: "KV storage not configured" },
      { status: 503 }
    )
  }

  try {
    const body = await request.json()

    // ===== Upsert / delete mode (primary path) =====
    if (Array.isArray(body.upsert) || Array.isArray(body.deleteIds)) {
      const upserts: TestCase[] = Array.isArray(body.upsert) ? body.upsert : []
      const deleteIds: string[] = Array.isArray(body.deleteIds) ? body.deleteIds : []

      const pipe = redis.pipeline()
      let cmds = 0
      for (const tc of upserts) {
        if (!tc || typeof tc.id !== "string") continue
        pipe.set(caseKey(tc.id), tc)
        pipe.set(summaryKey(tc.id), stripHeavyFields(tc))
        pipe.zadd(KEY_INDEX, { score: createdAtScore(tc), member: tc.id })
        cmds += 2
      }
      for (const id of deleteIds) {
        if (typeof id !== "string") continue
        pipe.del(caseKey(id))
        pipe.del(summaryKey(id))
        pipe.zrem(KEY_INDEX, id)
        cmds += 2
      }
      if (cmds > 0) await pipe.exec()
      const total = await redis.zcard(KEY_INDEX)
      return NextResponse.json({ success: true, total })
    }

    // ===== Legacy full-replace mode =====
    // Kept for migration scripts that ship the entire array. Diffs the
    // current key set against the incoming one and only touches what changed.
    const testCases: TestCase[] = body.testCases
    if (!Array.isArray(testCases)) {
      return NextResponse.json(
        { error: "Provide either { upsert, deleteIds } or { testCases }" },
        { status: 400 }
      )
    }

    const incomingIds = new Set(
      testCases.filter((tc) => tc && typeof tc.id === "string").map((tc) => tc.id)
    )
    const existingIds = (await redis.zrange<string[]>(KEY_INDEX, 0, -1)) || []

    const pipe = redis.pipeline()
    let cmds = 0
    for (const id of existingIds) {
      if (!incomingIds.has(id)) {
        pipe.del(caseKey(id))
        pipe.del(summaryKey(id))
        pipe.zrem(KEY_INDEX, id)
        cmds += 2
      }
    }
    for (const tc of testCases) {
      if (!tc || typeof tc.id !== "string") continue
      pipe.set(caseKey(tc.id), tc)
      pipe.set(summaryKey(tc.id), stripHeavyFields(tc))
      pipe.zadd(KEY_INDEX, { score: createdAtScore(tc), member: tc.id })
      cmds += 2
    }
    if (cmds > 0) await pipe.exec()
    const total = await redis.zcard(KEY_INDEX)
    return NextResponse.json({ success: true, total })
  } catch (error: any) {
    console.error("Failed to save test cases to KV:", error)
    return NextResponse.json(
      { error: `Failed to save test cases: ${error.message || "unknown error"}` },
      { status: 500 }
    )
  }
}
