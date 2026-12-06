import { currentAccount, json, toAccountView } from '@/lib/accounts/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const account = await currentAccount(request);
    if (!account) return json({ signedIn: false });
    return json({ signedIn: true, account: await toAccountView(account) });
  } catch (err: any) {
    console.error('[account] me failed:', err?.message);
    return json({ signedIn: false, error: 'server' }, 500);
  }
}
