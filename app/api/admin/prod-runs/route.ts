import { NextResponse } from 'next/server';
import { listProdRuns, requireAdmin } from '@/lib/admin/prod-runs';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function GET(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const url = new URL(request.url);
  const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10)));
  const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10));
  try {
    // Test runs are hidden unless asked for with ?tests=1.
    const includeTests = url.searchParams.get('tests') === '1';
    const { runs, total, tests } = await listProdRuns(limit, offset, { includeTests });
    return NextResponse.json({ runs, total, tests, includeTests, limit, offset });
  } catch (err: any) {
    return NextResponse.json(
      { error: 'list failed', detail: (err?.message || '').slice(0, 200) },
      { status: 500 },
    );
  }
}
