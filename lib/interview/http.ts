/**
 * Shared by the interview routes (app/api/interview/): request shapes, the
 * merge of what the browser sends into the record, and what a browser may be
 * told about an interview.
 */
import { z } from 'zod';
import { allAnswers, allQuestions, publicRound } from './engine';
import { redFlagForAnswer, redFlagsInText } from './red-flags';
import type { InterviewAnswer, InterviewRecord, OpeningAnswers, RedFlagCategory } from './types';

/** The wording a visitor agrees to by pressing "Start my case". Bump the version with the wording. */
export const AGREEMENT_VERSION = '2026-12-31-interview-start-v1';
export const AGREEMENT_TEXT =
  'By pressing Start my case, or adding documents, you agree that AI models will read what you write and add here, and to our terms and privacy policy. SecondLook does not diagnose.';

export const openingAnswersSchema = z
  .object({
    age: z.string().max(6).optional(),
    ageUnit: z.enum(['years', 'months', 'weeks']).optional(),
    sex: z.enum(['male', 'female', 'other']).optional(),
    onset: z.string().max(20).optional(),
    affect: z.number().int().min(0).max(3).optional(),
    tailored: z.object({ question: z.string().max(300), answer: z.string().max(2000) }).optional(),
  })
  .strict();

export const answerSchema = z.object({
  qid: z.string().max(60),
  value: z.enum(['yes', 'no', 'unsure', 'choice', 'text']),
  choice: z.string().max(120).optional(),
  text: z.string().max(4000).optional(),
});

/** Adds the opening answers the browser sent to those already held. */
export function mergeOpening(record: InterviewRecord, patch: OpeningAnswers | undefined): void {
  if (patch) record.openingAnswers = { ...record.openingAnswers, ...patch };
}

/**
 * Stores answers against the round their question belongs to (an answer to a
 * question that was never asked is dropped) and returns the urgent-care
 * message to show, if any answer calls for one that has not been shown.
 */
export function mergeAnswers(record: InterviewRecord, incoming: z.infer<typeof answerSchema>[] | undefined): RedFlagCategory | null {
  if (!incoming?.length) return null;
  const questions = new Map(allQuestions(record).map((q) => [q.id, q]));
  let urgent: RedFlagCategory | null = null;
  for (const raw of incoming) {
    const q = questions.get(raw.qid);
    if (!q) continue;
    const round = record.rounds.find((r) => r.round === q.round);
    if (!round) continue;
    const answer: InterviewAnswer = { ...raw, at: new Date().toISOString() };
    round.answers = [...round.answers.filter((a) => a.qid !== raw.qid), answer];
    const flag = redFlagForAnswer(q, answer, record.urgentShown);
    if (flag) {
      record.urgentShown = [...record.urgentShown, flag];
      urgent = urgent ?? flag;
    }
  }
  return urgent;
}

/** Urgent signs in free text that is not an answer to a question (the opening words, the tailored answer). */
export function flagText(record: InterviewRecord, text: string | undefined): RedFlagCategory | null {
  const flag = redFlagsInText(text || '').find((c) => !record.urgentShown.includes(c)) ?? null;
  if (flag) record.urgentShown = [...record.urgentShown, flag];
  return flag;
}

/** Everything a browser may know about an interview, for resuming one. */
export function publicState(record: InterviewRecord) {
  return {
    id: record.id,
    status: record.status,
    door: record.door,
    opening: record.opening,
    openingAnswers: record.openingAnswers,
    panel: record.panel,
    documents: record.documents.map((d) => ({ name: d.name, labs: d.labs?.length ?? 0, hasText: !!d.text })),
    rounds: record.rounds.map((r) => publicRound(record, r)),
    answers: allAnswers(record).map(({ qid, value, choice, text }) => ({ qid, value, choice, text })),
  };
}

/** A server-sent-events response. `run` sends each event; the stream closes when it returns. */
export function sse(run: (send: (data: unknown) => void) => void | Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (data: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          open = false; // the browser went away; the work still finishes and is saved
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
