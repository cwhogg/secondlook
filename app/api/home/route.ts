/**
 * GET /api/home[?run=<id>] — everything the Home page shows for one of the
 * signed-in person's reports (the newest unless one is named): the possible
 * diagnoses, their record, their conversations, and what has been added
 * since the report. Read only.
 */
import { getProdRun } from '@/lib/admin/prod-runs';
import { bumpStat, logAccountEvent } from '@/lib/accounts/store';
import { currentAccount, json, toAccountView } from '@/lib/accounts/session';
import { ageAdjective } from '@/lib/age';
import { listConversations } from '@/lib/assistant/conversations';
import { answeredQuestions, followupHistory, openRound, unanswered, UPDATE_LIMIT } from '@/lib/assistant/followup';
import { getAssistantCase } from '@/lib/assistant/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

export async function GET(request: Request) {
  const account = await currentAccount(request);
  if (!account) return json({ error: 'signed-out' }, 401);
  const view = await toAccountView(account);
  const updates = { used: account.updatesUsed ?? 0, limit: UPDATE_LIMIT };
  const wanted = new URL(request.url).searchParams.get('run');
  const id = wanted && account.runIds.includes(wanted) ? wanted : view.runs[0]?.id;
  const run = id ? await getProdRun(id) : null;
  if (!run || run.accountId !== account.id) return json({ email: view.email, reports: view.runs, report: null, updates });

  const c = await getAssistantCase(account.id, run.id);
  const pc = run.patientCase;
  const ranking = (run.refinedResult?.differentialDiagnoses || run.analysisResult.differentialDiagnoses || []).filter((d) => !d.expansionSource);
  const answers = answeredQuestions(c.followups);
  const waiting = openRound(c.followups);
  await bumpStat('home_view');
  await logAccountEvent(account.id, 'home_view', run.id);

  return json({
    email: view.email,
    reports: view.runs,
    report: {
      id: run.id,
      createdAt: run.createdAt,
      refined: !!run.refinedResult,
      // The same names, order and figures as the report's own list.
      diagnoses: ranking.slice(0, 10).map((d, i) => ({
        rank: i + 1,
        name: d.displayName || d.diagnosis,
        percent: Math.round(d.confidenceScore || 0),
        why: clip(String(d.clinicalReasoning || '').trim(), 900),
      })),
    },
    record: {
      about: `${ageAdjective(pc.demographics?.age)} ${pc.demographics?.sex || ''}`.trim(),
      history: clip(String(pc.chiefComplaint?.description || '').trim(), 6000),
      symptoms: (pc.symptoms || []).map((s) => ({ term: s.medicalTerm, phrase: s.originalPhrase })).filter((s) => s.term),
      absent: pc.excludedFindings || [],
      labs: (pc.labResults || []).map((l) => ({ name: String(l.testName), value: `${l.value}${l.unit ? ` ${l.unit}` : ''}` })),
      suspected: pc.patientHypothesis || null,
      additions: c.additions,
      answers,
    },
    questions: { waiting: waiting ? unanswered(waiting).length : 0, sets: (c.followups ?? []).length },
    conversations: listConversations(c.messages),
    // What an updated analysis would take in that this report did not have.
    updates: { ...updates, added: c.additions.length + (followupHistory(c.followups) ? answers.filter((a) => a.line).length : 0) },
  });
}
