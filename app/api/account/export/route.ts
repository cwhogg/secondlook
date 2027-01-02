import { getProdRun } from '@/lib/admin/prod-runs';
import { getIntegrativeRun } from '@/lib/admin/integrative-runs';
import { answeredQuestions } from '@/lib/assistant/followup';
import { getAssistantCase } from '@/lib/assistant/store';
import { bumpStat, logAccountEvent } from '@/lib/accounts/store';
import { currentAccount, json } from '@/lib/accounts/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Everything saved for the signed-in person, as one JSON file. */
export async function GET(request: Request) {
  const account = await currentAccount(request);
  if (!account) return json({ error: 'signed-out' }, 401);
  const reports = [];
  for (const id of account.runIds) {
    const run = await getProdRun(id);
    if (run && run.accountId === account.id) {
      const integrativeReports = [];
      for (const intId of run.integrativeIds || []) {
        const integrative = await getIntegrativeRun(intId);
        if (integrative) integrativeReports.push(integrative);
      }
      reports.push({
        id: run.id,
        createdAt: run.createdAt,
        patientCase: run.patientCase,
        analysisResult: run.analysisResult,
        refinedResult: run.refinedResult,
        integrativeReports,
        // The assistant conversation (as shown), what you added, and your ticked next steps.
        assistant: await (async () => {
          const c = await getAssistantCase(account.id, run.id);
          return {
            conversation: c.messages.map(({ removed, lookups, ...m }) => m),
            additions: c.additions,
            checklist: c.checklist,
            // Your answers to further questions from the AI specialists, asked after this report.
            furtherQuestions: answeredQuestions(c.followups).map(({ by, question, answer, at }) => ({ askedBy: by, question, answer, at })),
          };
        })(),
      });
    }
  }
  await bumpStat('export');
  await logAccountEvent(account.id, 'export');
  const body = {
    exportedAt: new Date().toISOString(),
    account: {
      email: account.email,
      createdAt: account.createdAt,
      lastSeenAt: account.lastSeenAt,
      consentVersion: account.consentVersion,
      adultConfirmedAt: account.adultConfirmedAt,
      daysSignedIn: account.activeDays,
    },
    intakeAnswers: account.intake || null,
    reports,
  };
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="secondlook-export-${new Date().toISOString().slice(0, 10)}.json"`,
      'Cache-Control': 'no-store',
    },
  });
}
