/** Saving a visitor's run and intake answers to their account. */
import type { AccountRecord } from '../types/account';
import { attachRunToAccount } from '../admin/prod-runs';
import { saveIntake, setRunClaim } from './store';

const RUN_ID = /^req_[A-Za-z0-9_-]{8,80}$/;
const MAX_INTAKE_BYTES = 400_000;

/**
 * Attach the run to the account. A run that has not finished yet gets a
 * claim instead, which the pipeline honours when it saves the run — so the
 * report reaches the account even if the visitor closes the tab.
 */
export async function claimRun(account: AccountRecord, requestId: unknown): Promise<'attached' | 'pending' | 'taken' | 'none'> {
  if (typeof requestId !== 'string' || !RUN_ID.test(requestId)) return 'none';
  const result = await attachRunToAccount(requestId, account.id);
  if (result === 'attached') return 'attached';
  if (result === 'taken') return 'taken';
  await setRunClaim(requestId, account.id);
  return 'pending';
}

export async function saveIntakeIfPresent(account: AccountRecord, intake: unknown): Promise<void> {
  if (!intake || typeof intake !== 'object') return;
  const { step1Data, step2Data, step3Data, step5Data } = intake as Record<string, unknown>;
  if (step1Data == null && step2Data == null) return;
  const payload = { step1Data, step2Data, step3Data, step5Data };
  if (JSON.stringify(payload).length > MAX_INTAKE_BYTES) return;
  await saveIntake(account.id, payload);
}
