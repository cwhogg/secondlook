/**
 * POST /api/interview/start — the first press of "Start my case".
 *
 * Records the light agreement shown under the story box and creates the
 * interview. No model reads anything here: the first model call is the panel
 * choice, which needs the age and sex (/api/interview/[id]/panel).
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { allow } from '@/lib/accounts/store';
import { saveConsent } from '@/lib/admin/consent-log';
import { extractIp } from '@/lib/admin/prod-runs';
import { AGREEMENT_TEXT, AGREEMENT_VERSION, flagText } from '@/lib/interview/http';
import { chooseMode } from '@/lib/interview/engine';
import { newInterviewId, saveInterview } from '@/lib/interview/store';
import type { InterviewRecord } from '@/lib/interview/types';

export const runtime = 'nodejs';
export const maxDuration = 15;

const schema = z.object({
  opening: z.string().max(100_000).default(''),
  door: z.enum(['story', 'documents']).default('story'),
  sessionId: z.string().max(80).optional(),
  agreementVersion: z.string().max(60),
  // Which question rules to use. Honoured outside production only (the simulator asks for one by name).
  mode: z.enum(['v1', 'v2']).optional(),
});

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'invalid request' }, { status: 400 });
  const { opening, door, sessionId, agreementVersion } = parsed.data;
  if (agreementVersion !== AGREEMENT_VERSION) return NextResponse.json({ error: 'The terms have changed. Please reload the page.' }, { status: 409 });
  if (door === 'story' && opening.trim().length < 3) return NextResponse.json({ error: 'Please write a sentence about what has been happening.' }, { status: 400 });

  const ip = extractIp(request.headers);
  // Each interview leads to paid model calls, so starts are limited per address.
  if (!(await allow('iv-start', ip || 'unknown', 8, 3600))) {
    return NextResponse.json({ error: 'Too many interviews were started from this connection. Please try again in an hour.' }, { status: 429 });
  }

  const now = new Date().toISOString();
  const record: InterviewRecord = {
    id: newInterviewId(),
    createdAt: now,
    updatedAt: now,
    ip,
    userAgent: request.headers.get('user-agent'),
    sessionId: sessionId ?? null,
    agreement: { version: AGREEMENT_VERSION, at: now },
    door,
    mode: chooseMode(parsed.data.mode),
    opening: opening.trim(),
    openingAnswers: {},
    documents: [],
    panel: [],
    rounds: [],
    urgentShown: [],
    status: 'open',
  };
  const urgent = flagText(record, record.opening);
  await saveInterview(record);
  // The agreement is also written to the consent log, which outlives the interview.
  await saveConsent({
    id: `csnt_${record.id}`,
    createdAt: now,
    ip,
    userAgent: record.userAgent,
    sessionId: record.sessionId ?? null,
    consentVersion: AGREEMENT_VERSION,
    method: 'button',
    agreed: { consentAnalysis: true, consentNotSubstitute: false, consentAccurate: false },
    texts: { analysis: AGREEMENT_TEXT, acknowledgments: '' },
  });
  return NextResponse.json({ id: record.id, urgent });
}
