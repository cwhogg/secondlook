/**
 * Integrative-panel analysis API.
 *
 * POST { clinicalRequestId }
 *   - Looks up the stored clinical run's patientCase from Upstash
 *   - Runs the integrative pipeline (5 specialists in parallel + synth)
 *   - Streams SSE progress events, ends with a `result` event
 *   - Persists the integrative run to `int:<newId>` for the results page
 *
 * This route is intentionally isolated from the clinical /analyze-patient-v2
 * pipeline: different orchestrator, different persistence keyspace, no shared
 * state. The clinical run record lists the integrative reports made from it
 * (`integrativeIds`), so a report is found again from the run, is not made
 * twice, and is kept or deleted together with the run.
 */
import { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { executeIntegrativePipeline } from '@/lib/pipeline/integrative-orchestrator';
import { waitUntil } from '@vercel/functions';
import {
  beginIntegrativeRun,
  endIntegrativeRun,
  getIntegrativeRun,
  saveIntegrativeRun,
} from '@/lib/admin/integrative-runs';
import { linkIntegrativeToRun } from '@/lib/admin/prod-runs';
import { Redis } from '@upstash/redis';
import type { ProdRunRecord } from '@/lib/admin/prod-runs';

// Same 10-minute ceiling as the clinical route — the 5 parallel specialists
// dominate wall-clock and each can take 20-40s on gpt-4.1.
export const maxDuration = 600;

const bodySchema = z.object({
  clinicalRequestId: z.string().min(6),
});

async function fetchClinicalRun(clinicalRequestId: string): Promise<ProdRunRecord | null> {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  const redis = new Redis({ url, token });
  const raw = await redis.get<string | ProdRunRecord>(`pr:${clinicalRequestId}`);
  if (!raw) return null;
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

export async function POST(request: NextRequest) {
  const requestId = `int_${randomUUID()}`;

  let clinicalRequestId: string;
  try {
    const parsed = bodySchema.parse(await request.json());
    clinicalRequestId = parsed.clinicalRequestId;
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'Invalid request body: expected { clinicalRequestId }', requestId }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (!process.env.OPENAI_API_KEY || !process.env.ANTHROPIC_API_KEY) {
    return new Response(
      JSON.stringify({ error: 'AI service not fully configured', requestId }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  }

  const clinicalRun = await fetchClinicalRun(clinicalRequestId);
  if (!clinicalRun) {
    return new Response(
      JSON.stringify({ error: `Clinical run not found: ${clinicalRequestId}`, requestId }),
      { status: 404, headers: { 'Content-Type': 'application/json' } },
    );
  }

  const patientCase = clinicalRun.patientCase;
  console.log(`[${requestId}] Integrative panel starting from clinical ${clinicalRequestId}`);

  const sse = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
  const sseHeaders = {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  };

  // Already made for this run: hand back the saved report instead of paying for a second one.
  const existingId = clinicalRun.integrativeIds?.[clinicalRun.integrativeIds.length - 1];
  const existing = existingId ? await getIntegrativeRun(existingId) : null;
  if (existing) {
    return new Response(sse({ type: 'result', requestId: existing.requestId, success: true, analysis: existing, reused: true }), { headers: sseHeaders });
  }
  // Another page (or tab) started one moments ago: tell the caller to wait for it.
  if (!(await beginIntegrativeRun(clinicalRequestId))) {
    return new Response(sse({ type: 'pending', requestId }), { headers: sseHeaders });
  }

  // The run is decoupled from the stream and kept alive by waitUntil, so it
  // finishes and is saved even if the visitor moves to another page.
  const encoder = new TextEncoder();
  const ctl: { current: ReadableStreamDefaultController<Uint8Array> | null } = { current: null };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      ctl.current = controller;
    },
    cancel() {
      ctl.current = null;
    },
  });
  const send = (data: any) => {
    if (!ctl.current) return;
    try {
      ctl.current.enqueue(encoder.encode(sse(data)));
    } catch {
      ctl.current = null;
    }
  };

  const runPromise = (async () => {
    try {
      const result = await executeIntegrativePipeline(patientCase, requestId, clinicalRequestId, (event) => {
        send({ type: 'progress', requestId, ...event });
      });
      try {
        if (await saveIntegrativeRun(result)) await linkIntegrativeToRun(clinicalRequestId, result.requestId);
      } catch (err: any) {
        console.warn(`[${requestId}] persist failed (non-fatal):`, err?.message);
      }
      send({ type: 'result', requestId, success: true, analysis: result });
    } catch (err: any) {
      console.error(`[${requestId}] Integrative pipeline error:`, err?.message);
      try {
        const Sentry = await import('@sentry/nextjs');
        Sentry.captureException(err, { tags: { surface: 'analyze-integrative-v1', requestId } });
      } catch { /* Sentry optional */ }
      send({ type: 'error', requestId, error: err?.message || 'unknown error' });
    } finally {
      await endIntegrativeRun(clinicalRequestId);
      const c = ctl.current;
      ctl.current = null;
      if (c) {
        try {
          c.close();
        } catch {
          /* already closed */
        }
      }
    }
  })();
  waitUntil(runPromise);

  return new Response(stream, { headers: sseHeaders });
}
