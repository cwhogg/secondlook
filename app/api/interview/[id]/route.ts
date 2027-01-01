/**
 * GET /api/interview/[id] — what the browser needs to pick an interview up
 * again (a reload, or "save and finish later"). The id is long, random and
 * known only to the browser that started the interview, so it is treated as
 * the key to it, as a report's request id is.
 */
import { NextResponse } from 'next/server';
import { publicState } from '@/lib/interview/http';
import { getInterview } from '@/lib/interview/store';

export const runtime = 'nodejs';
export const maxDuration = 15;

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const record = await getInterview(params.id);
  if (!record) return NextResponse.json({ error: 'interview not found' }, { status: 404 });
  return NextResponse.json(publicState(record));
}
