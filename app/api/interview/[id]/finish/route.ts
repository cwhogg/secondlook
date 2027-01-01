/**
 * POST /api/interview/[id]/finish — writes the interview up.
 *
 * Returns the values for the intake's own storage keys (history, start date,
 * severity, demographics, lab values), so the analysis page runs unchanged.
 * Can be called more than once: the visitor may go back, change an answer and
 * finish again.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { compileRecord } from '@/lib/interview/engine';
import { intakeKeys } from '@/lib/interview/compile';
import { answerSchema, mergeAnswers, mergeOpening, openingAnswersSchema } from '@/lib/interview/http';
import { getInterview, saveInterview } from '@/lib/interview/store';

export const runtime = 'nodejs';
export const maxDuration = 15;

const schema = z.object({ openingAnswers: openingAnswersSchema.optional(), answers: z.array(answerSchema).max(40).optional() });

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const record = await getInterview(params.id);
  if (!record) return NextResponse.json({ error: 'interview not found' }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid request' }, { status: 400 });
  mergeOpening(record, parsed.data.openingAnswers);
  mergeAnswers(record, parsed.data.answers);
  const compiled = compileRecord(record);
  record.status = 'finished';
  record.finishedAt = new Date().toISOString();
  await saveInterview(record);
  return NextResponse.json({
    keys: intakeKeys({ compiled, openingAnswers: record.openingAnswers, documents: record.documents }),
    unknown: compiled.unknown,
    truncated: compiled.truncated,
  });
}
