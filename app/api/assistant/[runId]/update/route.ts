import { bumpStat, logAccountEvent } from '@/lib/accounts/store';
import { json, sameOrigin } from '@/lib/accounts/session';
import { ownedRun } from '@/lib/assistant/access';
import { getAssistantCase } from '@/lib/assistant/store';

export const runtime = 'nodejs';

/**
 * "Update my analysis": returns the visitor's saved intake answers with the
 * information they added since folded in. The browser puts these back into
 * the intake and sends the visitor to the Review step, so the unchanged
 * pipeline runs on the fuller case and they see what was read from it.
 * Typed notes are appended to the history; documents join the uploads.
 */
export async function POST(request: Request, { params }: { params: { runId: string } }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const owned = await ownedRun(request, params.runId);
  if ('error' in owned) return owned.error;
  const { account, run } = owned;
  const c = await getAssistantCase(account.id, run.id);
  if (c.additions.length === 0) return json({ error: 'nothing-added' }, 400);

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
  const primaryConcern = newNotes.length ? `${base}\n\n${newNotes.map((a) => `Update on ${a.at.slice(0, 10)}: ${a.text}`).join('\n\n')}`.trim() : base;
  void noteText;

  const haveDoc = new Set((step3.documents || []).map((d: any) => d.extractedText));
  step3.documents = [
    ...(step3.documents || []),
    ...documents.filter((a) => !haveDoc.has(a.text)).map((a) => ({ fileName: a.sourceName || `Added ${a.at.slice(0, 10)}`, extractedText: a.text })),
  ];

  await bumpStat('analysis_update');
  await logAccountEvent(account.id, 'analysis_update', run.id);
  return json({
    ok: true,
    // complete = the browser can go straight to Review; otherwise the visitor re-checks the first steps.
    complete: !!(step1Data && step2),
    intake: {
      step1Data,
      step2Data: step2 ? { ...step2, primaryConcern } : { primaryConcern },
      step3Data: step3,
    },
  });
}
