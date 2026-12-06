/** Permanent removal of an account and everything saved in it. */
import type { AccountRecord } from '../types/account';
import { deleteProdRun, getProdRun } from '../admin/prod-runs';
import { bumpStat, deleteAccountRecord } from './store';
import { deleteAssistantCase } from '../assistant/store';

export async function deleteAccountAndData(account: AccountRecord): Promise<{ reportsDeleted: number }> {
  let reportsDeleted = 0;
  for (const id of account.runIds) {
    const run = await getProdRun(id);
    // Only runs that belong to this account are removed.
    if (run && run.accountId === account.id) {
      await deleteProdRun(id);
      reportsDeleted++;
    }
    // The conversation, additions and tick-offs kept for that report.
    await deleteAssistantCase(account.id, id);
  }
  await deleteAccountRecord(account);
  await bumpStat('account_deleted');
  return { reportsDeleted };
}
