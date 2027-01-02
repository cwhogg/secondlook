/**
 * POST /api/interview/[id]/first-read — reads the opening words ahead of time.
 *
 * Called as the age and sex question appears, so the read is finished by the
 * time it is answered and the panel can be chosen that much sooner. The
 * result is kept for `[id]/panel`; only the one opening question written from
 * the visitor's words is returned. Nothing depends on this call: if it fails
 * or is never made, the panel request does the read itself.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { allow } from '@/lib/accounts/store';
import { readOpeningAhead } from '@/lib/interview/engine';
import { getInterview } from '@/lib/interview/store';

export const runtime = 'nodejs';
export const maxDuration = 60;

// `opening` is sent by a visitor who came in with documents and then added a few words of their own.
const schema = z.object({ opening: z.string().max(100_000).optional() });

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const record = await getInterview(params.id);
  if (!record) return NextResponse.json({ error: 'interview not found' }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'invalid request' }, { status: 400 });
  // The panel is chosen already: there is nothing left to prepare.
  if (record.panel.length === 5) return NextResponse.json({ tailored: null });
  if (!(await allow('iv-first-read', record.id, 4, 3600))) return NextResponse.json({ error: 'too many requests' }, { status: 429 });
  try {
    const read = await readOpeningAhead(record, parsed.data.opening);
    return NextResponse.json({ tailored: read?.tailored ?? null });
  } catch (err: any) {
    console.error(`[interview ${record.id}] reading ahead failed:`, err?.message);
    return NextResponse.json({ tailored: null });
  }
}
