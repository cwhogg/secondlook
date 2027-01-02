/**
 * The visitor's own record, cut into numbered items (C1, C2, …) that an
 * answer can cite: what they entered, what the report says, and anything
 * they added afterwards. Nothing here is looked up; it is all theirs.
 */
import type { ProdRunRecord } from '../admin/prod-runs';
import type { Addition, FollowupRound, RecordItem } from '../types/assistant';
import { answeredQuestions } from './followup';
import { ageAdjective } from '../age';

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const role = (agent?: string) => (agent ? agent.replace(/-/g, ' ').replace(/\bagent\b/i, '').trim() : '');

export function buildRecordItems(run: ProdRunRecord, additions: Addition[] = [], followups: FollowupRound[] = []): RecordItem[] {
  const items: RecordItem[] = [];
  const add = (label: string, text: string) => {
    const t = text.trim();
    if (t) items.push({ id: `C${items.length + 1}`, label, text: t });
  };
  const pc = run.patientCase;
  const report = run.analysisResult;

  add('About you', `${ageAdjective(pc.demographics?.age)} ${pc.demographics?.sex || ''}`.trim());
  if (pc.chiefComplaint?.description) add('Your history, in your words', clip(pc.chiefComplaint.description, 6000));
  if (pc.symptoms?.length) {
    add(
      'Symptoms taken from your history',
      pc.symptoms.map((s) => `${s.medicalTerm} (you wrote: "${s.originalPhrase}")`).join('; '),
    );
  }
  if (pc.excludedFindings?.length) add('Findings you said you do not have', pc.excludedFindings.join('; '));
  if (pc.confirmedFindings?.length) add('Findings you confirmed', pc.confirmedFindings.join('; '));
  if (pc.labResults?.length) {
    add('Lab results you provided', pc.labResults.map((l) => `${l.testName}: ${l.value}${l.unit ? ` ${l.unit}` : ''}`).join('; '));
  }
  if (pc.patientHypothesis) add('What you suspected', pc.patientHypothesis);

  // The ranking the visitor last saw: refined if they answered the clarifying questions.
  const refined = run.refinedResult;
  const ranking = (refined?.differentialDiagnoses || report.differentialDiagnoses || []).filter((d) => !d.expansionSource);
  if (refined?.answers?.length) {
    const questions = new Map((report.clarifyingQuestions || []).map((q: any) => [q.id, q.question]));
    add(
      'Your answers to the clarifying questions',
      (refined.answers as any[]).map((a) => `${questions.get(a.questionId) || a.questionId}: ${a.answer}`).join(' | '),
    );
  }

  ranking.slice(0, 8).forEach((d, i) => {
    const score = d.evidenceScore ?? d.confidenceScore;
    const by = (d.sourceAgents?.length ? d.sourceAgents : (d.sourceAgent || '').split(',')).map((a) => role(a)).filter(Boolean);
    const evidence = (list: typeof d.supportingEvidence) =>
      (list || []).slice(0, 8).map((e) => `${e.finding}${e.attributedTo ? ` (noted by the ${role(e.attributedTo)} on your panel)` : ''}`).join('; ');
    add(
      `Report: number ${i + 1} on your list, ${d.displayName || d.diagnosis}`,
      [
        `Ranked ${i + 1}. Criteria-fit score ${score} of 100 (how well the diagnostic criteria are met; this is not a probability).`,
        by.length ? `Raised by these members of your panel: ${by.join(', ')}.` : '',
        d.clinicalReasoning ? `Panel reasoning: ${clip(d.clinicalReasoning, 1400)}` : '',
        evidence(d.supportingEvidence) ? `Evidence for: ${evidence(d.supportingEvidence)}.` : '',
        evidence(d.contradictoryEvidence) ? `Evidence against: ${evidence(d.contradictoryEvidence)}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
  });

  const assessment = refined?.overallAssessment || report.overallAssessment;
  if (assessment) add('Report: overall assessment', clip(assessment, 2500));
  if (report.recommendedTesting?.length) {
    add(
      'Report: recommended tests',
      report.recommendedTesting.map((t) => `${t.testName} (${t.urgency}): ${t.rationale}`).join(' | '),
    );
  }
  const ns = report.nextSteps;
  if (ns) {
    add(
      'Report: next steps',
      [
        ns.immediateActions?.length ? `Actions: ${ns.immediateActions.join('; ')}.` : '',
        ns.specialistReferrals?.length ? `Specialists to see: ${ns.specialistReferrals.join('; ')}.` : '',
        ns.followUpTiming ? `Follow-up: ${ns.followUpTiming}.` : '',
        ns.redFlags?.length ? `Seek urgent care for: ${ns.redFlags.join('; ')}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }
  if (report.sourcedFindings?.statements?.length) {
    const src = new Map(report.sourcedFindings.sources.map((s) => [s.id, `${s.sourceName}${s.date ? ` ${s.date}` : ''}: ${s.title}`]));
    add(
      'Report: what published sources say',
      report.sourcedFindings.statements
        .map((s) => `${s.text}${s.cites.length ? ` [${s.cites.map((c) => src.get(c) || c).join('; ')}]` : ''}`)
        .join(' | '),
    );
  }
  if (report.dataGaps?.length) {
    add('Report: information that is missing', report.dataGaps.map((g) => `${g.description} (${g.priority} priority)`).join(' | '));
  }
  for (const a of additions) {
    add(
      `You added on ${a.at.slice(0, 10)}${a.sourceName ? ` (${a.sourceName})` : ''}`,
      clip(a.text, 4000),
    );
  }
  // Answers to the AI specialists' further questions: part of the record, not yet part of any ranking.
  const answered = answeredQuestions(followups);
  if (answered.length) {
    add(
      'Your answers to further questions since the report (not yet part of the ranking)',
      clip(answered.map((a) => `${a.question} — ${a.answer}`).join(' | '), 6000),
    );
  }
  return items;
}

/** The stable id of each tick-off item, and its text, from the report's tests and next steps. */
export function buildChecklist(run: ProdRunRecord): { key: string; group: string; text: string; detail?: string }[] {
  const report = run.analysisResult;
  const out: { key: string; group: string; text: string; detail?: string }[] = [];
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
  (report.recommendedTesting || []).forEach((t) => out.push({ key: `test:${slug(t.testName)}`, group: 'Tests to ask about', text: t.testName, detail: t.rationale }));
  (report.nextSteps?.specialistReferrals || []).forEach((r) => out.push({ key: `ref:${slug(r)}`, group: 'Specialists to see', text: r }));
  (report.nextSteps?.immediateActions || []).forEach((a) => out.push({ key: `act:${slug(a)}`, group: 'Things to do', text: a }));
  // Two items can share a slug; keep the first.
  const seen = new Set<string>();
  return out.filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true)));
}
