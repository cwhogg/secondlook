/**
 * POST /api/interview/[id]/answer — saves answers as they are given, so an
 * interview that is abandoned still holds what was said, and checks each one
 * for urgent signs. Returns the urgent-care category to show, if any.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { answerSchema, flagText, mergeAnswers, mergeOpening, openingAnswersSchema } from '@/lib/interview/http';
import { getInterview, saveInterview } from '@/lib/interview/store';

export const runtime = 'nodejs';
export const maxDuration = 15;

const schema = z.object({ openingAnswers: openingAnswersSchema.optional(), answers: z.array(answerSchema).max(40).optional() });

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const record = await getInterview(params.id);
  if (!record) return NextResponse.json({ error: 'interview not found' }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'invalid request' }, { status: 400 });
  mergeOpening(record, parsed.data.openingAnswers);
  const urgent = mergeAnswers(record, parsed.data.answers) ?? flagText(record, parsed.data.openingAnswers?.tailored?.answer);
  await saveInterview(record);
  return NextResponse.json({ ok: true, urgent });
}
