/**
 * What the assistant keeps for one account and one report:
 *   acase:<accountId>:<runId>   AssistantCase JSON (messages, additions, tick-offs), no expiry
 * Deleted with the report or the account; included in the account export.
 */
import type { AssistantCase } from '../types/assistant';
import { accountsRedis } from '../accounts/store';

const MAX_MESSAGES = 200;
const key = (accountId: string, runId: string) => `acase:${accountId}:${runId}`;

export async function getAssistantCase(accountId: string, runId: string): Promise<AssistantCase> {
  const empty: AssistantCase = { runId, messages: [], additions: [], checklist: {} };
  const redis = accountsRedis();
  if (!redis) return empty;
  const raw = await redis.get(key(accountId, runId));
  if (!raw) return empty;
  try {
    const c = (typeof raw === 'string' ? JSON.parse(raw) : raw) as AssistantCase;
    return { ...empty, ...c };
  } catch {
    return empty;
  }
}

export async function saveAssistantCase(accountId: string, c: AssistantCase): Promise<void> {
  const redis = accountsRedis();
  if (!redis) throw new Error('storage not configured');
  const trimmed: AssistantCase = { ...c, messages: c.messages.slice(-MAX_MESSAGES) };
  await redis.set(key(accountId, c.runId), JSON.stringify(trimmed));
}

/** Read, change, write. One person uses an account, so a simple read-modify-write is enough. */
export async function updateAssistantCase(
  accountId: string,
  runId: string,
  change: (c: AssistantCase) => void,
): Promise<AssistantCase> {
  const c = await getAssistantCase(accountId, runId);
  change(c);
  await saveAssistantCase(accountId, c);
  return c;
}

export async function deleteAssistantCase(accountId: string, runId: string): Promise<void> {
  const redis = accountsRedis();
  if (!redis) return;
  await redis.del(key(accountId, runId));
}
