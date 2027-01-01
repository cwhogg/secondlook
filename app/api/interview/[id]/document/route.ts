/**
 * POST /api/interview/[id]/document — adds what was read from a document.
 *
 * The browser reads the file with the existing readers (/api/extract-document,
 * /api/extract-labs) and sends the result here. Text joins the history; lab
 * values travel as lab results.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getInterview, saveInterview } from '@/lib/interview/store';

export const runtime = 'nodejs';
export const maxDuration = 15;

const MAX_DOCUMENTS = 12;
const schema = z.object({
  name: z.string().min(1).max(200),
  text: z.string().max(100_000).optional(),
  labs: z.array(z.object({ testName: z.string().max(200), value: z.string().max(200) }).passthrough()).max(400).optional(),
});

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const record = await getInterview(params.id);
  if (!record) return NextResponse.json({ error: 'interview not found' }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.text?.trim() && !parsed.data.labs?.length)) return NextResponse.json({ error: 'nothing to add' }, { status: 400 });
  // The reader can report one file twice: once as text, once as lab values.
  // It is kept as one document, and when it has lab values its raw text is
  // dropped, since the values travel as lab results.
  const same = record.documents.find((d) => d.name === parsed.data.name);
  if (!same && record.documents.length >= MAX_DOCUMENTS) return NextResponse.json({ error: `You can add up to ${MAX_DOCUMENTS} documents.` }, { status: 400 });
  const labs = parsed.data.labs?.length ? parsed.data.labs : same?.labs;
  const merged = { name: parsed.data.name, labs, text: labs?.length ? undefined : parsed.data.text?.trim() || same?.text, addedAt: same?.addedAt ?? new Date().toISOString() };
  record.documents = same ? record.documents.map((d) => (d === same ? merged : d)) : [...record.documents, merged];
  await saveInterview(record);
  return NextResponse.json({ ok: true, count: record.documents.length });
}
