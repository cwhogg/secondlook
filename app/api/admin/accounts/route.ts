import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/prod-runs';
import { buildAccountsReport } from '@/lib/accounts/admin-report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const authFail = requireAdmin(request);
  if (authFail) return authFail;
  try {
    return NextResponse.json({ requestId: `req_${crypto.randomUUID()}`, ...(await buildAccountsReport()) });
  } catch (err: any) {
    return NextResponse.json({ error: (err?.message || 'failed').slice(0, 200) }, { status: 500 });
  }
}
