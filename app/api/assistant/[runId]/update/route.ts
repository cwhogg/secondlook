import { bumpStat, getAccount, logAccountEvent, saveAccount } from '@/lib/accounts/store';
import { json, sameOrigin } from '@/lib/accounts/session';
import { ownedRun } from '@/lib/assistant/access';
import { followupHistory, UPDATE_LIMIT } from '@/lib/assistant/followup';
import { getAssistantCase } from '@/lib/assistant/store';

export const runtime = 'nodejs';

/**
 * "Update my analysis": returns the visitor's saved intake answers with the
 * information they added since folded in. The browser puts these back into
 * the intake and sends the visitor to the Review step, so the unchanged
 * pipeline runs on the fuller case and they see what was read from it.
 * Typed notes and the answers to further questions are appended to the
 * history; documents join the uploads.
 *
 * An account can do this UPDATE_LIMIT times (owner, 2027-01-01). Pressing the
 * button does not use one: it is counted when the new report is saved to the
 * account (`addRunToAccount`), which this route prepares by noting which
 * report the update started from.
 */
export async function POST(request: Request, { params }: { params: { runId: string } }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const owned = await ownedRun(request, params.runId);
  if ('error' in owned) return owned.error;
  const { account, run } = owned;
  const c = await getAssistantCase(account.id, run.id);
  const answers = followupHistory(c.followups);
  if (c.additions.length === 0 && !answers) return json({ error: 'nothing-added' }, 400);
  const used = account.updatesUsed ?? 0;
  if (used >= UPDATE_LIMIT) return json({ error: 'update-limit', used, limit: UPDATE_LIMIT }, 403);

  const saved = account.intake;
  const step1Data: any = saved?.step1Data || null;
  const step2: any = saved?.step2Data ? { ...(saved.step2Data as any) } : null;
  const step3: any = { labResults: [], photos: [], documents: [], ...((saved?.step3Data as any) || {}) };

  const notes = c.additions.filter((a) => a.kind === 'note');
  const documents = c.additions.filter((a) => a.kind === 'document');
  const noteText = notes.map((a) => `Update on ${a.at.slice(0, 10)}: ${a.text}`).join('\n\n');
  // Without saved intake answers (a login created on another device), start
  // from the history the report was made from and ask the visitor to check it.
  const base = step2?.primaryConcern ?? run.patientCase.chiefComplaint?.description ?? '';
  const already = (text: string) => base.includes(text);
  const newNotes = notes.filter((a) => !already(a.text));
  // Answers already written into the history (an update that was started and not run) are not written twice.
  const newAnswers = followupHistory(c.followups, base);
  const primaryConcern = [base, ...newNotes.map((a) => `Update on ${a.at.slice(0, 10)}: ${a.text}`), newAnswers].filter(Boolean).join('\n\n').trim();
  void noteText;

  const haveDoc = new Set((step3.documents || []).map((d: any) => d.extractedText));
  step3.documents = [
    ...(step3.documents || []),
    ...documents.filter((a) => !haveDoc.has(a.text)).map((a) => ({ fileName: a.sourceName || `Added ${a.at.slice(0, 10)}`, extractedText: a.text })),
  ];

  // Read again before writing: the account may have changed since the session was read.
  const fresh = await getAccount(account.id);
  if (fresh) {
    fresh.pendingUpdate = { fromRunId: run.id, at: new Date().toISOString() };
    await saveAccount(fresh);
  }
  await bumpStat('analysis_update');
  await logAccountEvent(account.id, 'analysis_update', run.id);
  return json({
    ok: true,
    updates: { used, limit: UPDATE_LIMIT },
    // complete = the browser can go straight to Review; otherwise the visitor re-checks the first steps.
    complete: !!(step1Data && step2),
    intake: {
      step1Data,
      step2Data: step2 ? { ...step2, primaryConcern } : { primaryConcern },
      step3Data: step3,
    },
  });
}
