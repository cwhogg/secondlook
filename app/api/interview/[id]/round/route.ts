/**
 * POST /api/interview/[id]/round — one round of questions from the panel.
 *
 * Streams what is really happening (server-sent events): each AI specialist
 * finishing its turn, then the questions kept. The waiting screen is drawn
 * from these events and nothing else.
 *
 *   data: {"type":"round-started", ...}
 *   data: {"type":"specialist-done", "by":"neurologist", ...}   (one per specialist)
 *   data: {"type":"choosing"}
 *   data: {"type":"round", "round": PublicRound}                (the end)
 *   data: {"type":"error", "error":"..."}
 *
 * Asking for a round that already exists returns it again without running
 * anything, so a reload or a dropped connection costs nothing.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { allow } from '@/lib/accounts/store';
import { publicRound, runRound, modeOf } from '@/lib/interview/engine';
import { answerSchema, mergeAnswers, mergeOpening, openingAnswersSchema } from '@/lib/interview/http';
import { anotherRound, ROUND_CEILING } from '@/lib/interview/rules';
import { getInterview, saveInterview } from '@/lib/interview/store';

export const runtime = 'nodejs';
export const maxDuration = 180;

const schema = z.object({
  round: z.number().int().min(1).max(ROUND_CEILING),
  openingAnswers: openingAnswersSchema.optional(),
  answers: z.array(answerSchema).max(40).optional(),
});

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const record = await getInterview(params.id);
  if (!record) return NextResponse.json({ error: 'interview not found' }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'invalid request' }, { status: 400 });
  const n = parsed.data.round;
  if (record.panel.length === 0) return NextResponse.json({ error: 'the panel has not been chosen yet' }, { status: 409 });

  mergeOpening(record, parsed.data.openingAnswers);
  mergeAnswers(record, parsed.data.answers);

  const existing = record.rounds.find((r) => r.round === n);
  if (existing) {
    await saveInterview(record);
    return sse((send) => send({ type: 'round', round: publicRound(record, existing) }));
  }
  const previous = record.rounds.find((r) => r.round === n - 1);
  if (n > 1 && (!previous || !anotherRound(previous.round, previous.turns, modeOf(record)))) {
    return NextResponse.json({ error: 'the interview is complete', done: true }, { status: 409 });
  }
  if (!(await allow('iv-round', record.id, 4, 3600))) return NextResponse.json({ error: 'too many requests' }, { status: 429 });

  return sse(async (send) => {
    try {
      const round = await runRound(record, n, send);
      await saveInterview(record);
      send({ type: 'round', round: publicRound(record, round) });
    } catch (err: any) {
      console.error(`[interview ${record.id}] round ${n} failed:`, err?.message);
      send({ type: 'error', error: 'The panel could not finish this round. You can continue to your result.' });
    }
  });
}

function sse(run: (send: (data: unknown) => void) => void | Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (data: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          open = false; // the browser went away; the round still finishes and is saved
        }
      };
      // A comment line every 10s keeps proxies from closing a quiet connection.
      const beat = setInterval(() => {
        try {
          if (open) controller.enqueue(encoder.encode(': waiting\n\n'));
        } catch {
          open = false;
        }
      }, 10_000);
      try {
        await run(send);
      } finally {
        clearInterval(beat);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' } });
}
