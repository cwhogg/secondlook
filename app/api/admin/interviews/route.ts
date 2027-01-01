/**
 * GET /api/admin/interviews          the newest interviews, as short rows
 * GET /api/admin/interviews?id=iv_…  one interview in full
 *
 * Admin only. Interviews are kept 90 days, including ones that were
 * abandoned, so the owner can read what was asked and answered.
 */
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/prod-runs';
import { compileRecord } from '@/lib/interview/engine';
import { getInterview, listInterviews } from '@/lib/interview/store';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function GET(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  try {
    if (id) {
      const record = await getInterview(id);
      if (!record) return NextResponse.json({ error: 'not found' }, { status: 404 });
      return NextResponse.json({ interview: record, history: compileRecord(record).history });
    }
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '100', 10)));
    const { total, records } = await listInterviews(0, limit);
    return NextResponse.json({
      total,
      interviews: records.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        status: r.status,
        door: r.door,
        ip: r.ip,
        age: r.openingAnswers.age ?? null,
        sex: r.openingAnswers.sex ?? null,
        openingChars: r.opening.length,
        panel: r.panel.map((p) => p.label),
        rounds: r.rounds.length,
        asked: r.rounds.reduce((n, x) => n + x.asked.length, 0),
        answered: r.rounds.reduce((n, x) => n + x.answers.length, 0),
        documents: r.documents.length,
        urgent: r.urgentShown,
        panelError: r.panelError ?? null,
      })),
    });
  } catch (err: any) {
    return NextResponse.json({ error: 'list failed', detail: String(err?.message || '').slice(0, 200) }, { status: 500 });
  }
}
