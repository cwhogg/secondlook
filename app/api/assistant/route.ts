import { currentAccount, json } from '@/lib/accounts/session';
import { listConversations } from '@/lib/assistant/conversations';
import { getAssistantCase } from '@/lib/assistant/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The signed-in person's conversations, report by report, for the list beside the conversation. */
export async function GET(request: Request) {
  const account = await currentAccount(request);
  if (!account) return json({ error: 'signed-out' }, 401);
  const reports = await Promise.all(
    account.runIds.slice(0, 30).map(async (runId) => ({ runId, conversations: listConversations((await getAssistantCase(account.id, runId)).messages) })),
  );
  return json({ reports });
}
