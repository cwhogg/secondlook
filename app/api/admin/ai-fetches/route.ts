import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/prod-runs';
import { readAiFetches } from '@/lib/admin/ai-fetch-store';

export const dynamic = 'force-dynamic';

/** Pages fetched by AI assistants and crawlers over the last 30 days, for /admin/sessions. */
export async function GET(request: Request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  return NextResponse.json(await readAiFetches(30));
}
