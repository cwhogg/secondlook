import { NextResponse } from 'next/server';
import { getProdRunSummaries, requireAdmin } from '@/lib/admin/prod-runs';
import { getAccount, readAccountEvents } from '@/lib/accounts/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const authFail = requireAdmin(request);
  if (authFail) return authFail;
  const account = await getAccount(params.id);
  if (!account) return NextResponse.json({ error: 'not-found' }, { status: 404 });
  // The password hash never leaves the server.
  const { passwordHash, intake, ...safe } = account;
  return NextResponse.json({
    requestId: `req_${crypto.randomUUID()}`,
    account: { ...safe, hasSavedIntake: !!intake },
    runs: await getProdRunSummaries(account.runIds),
    events: await readAccountEvents(account.id),
  });
}
