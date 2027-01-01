/**
 * POST /api/interview/[id]/panel — chooses the five AI specialists.
 *
 * Called as soon as the age and sex are answered. Reads the opening words
 * with a fast model, then runs the existing triage to rank the 15
 * specialties. Also returns the one opening question written from what the
 * visitor wrote.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { allow } from '@/lib/accounts/store';
import { choosePanel } from '@/lib/interview/engine';
import { flagText, mergeOpening, openingAnswersSchema } from '@/lib/interview/http';
import { getInterview, saveInterview } from '@/lib/interview/store';

export const runtime = 'nodejs';
export const maxDuration = 90;

// `opening` is sent by a visitor who came in with documents and then added a few words of their own.
const schema = z.object({ openingAnswers: openingAnswersSchema, opening: z.string().max(100_000).optional() });

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const record = await getInterview(params.id);
  if (!record) return NextResponse.json({ error: 'interview not found' }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !parsed.data.openingAnswers.age || !parsed.data.openingAnswers.sex) {
    return NextResponse.json({ error: 'age and sex are needed to choose the panel' }, { status: 400 });
  }
  mergeOpening(record, parsed.data.openingAnswers);
  if (parsed.data.opening?.trim() && record.panel.length === 0) {
    record.opening = parsed.data.opening.trim();
    flagText(record, record.opening);
  }
  // Already chosen (a reload, or the answer was changed): keep the panel the visitor has seen.
  if (record.panel.length === 5) {
    await saveInterview(record);
    return NextResponse.json({ panel: record.panel, tailored: null });
  }
  if (!(await allow('iv-panel', record.id, 4, 3600))) return NextResponse.json({ error: 'too many requests' }, { status: 429 });
  const { panel, tailored } = await choosePanel(record);
  await saveInterview(record);
  return NextResponse.json({ panel, tailored });
}
