/**
 * Runs one set of further questions for a saved report: each of the report's
 * five AI specialists takes a turn in parallel, then the interview's own
 * rules keep up to five questions (one question per fact, rare rule-in
 * questions first; lib/interview/rules.ts).
 *
 * These are the interview specialists (lib/interview/agents.ts), given the
 * report's ranked list as well as the history. The analysis is not touched
 * and no ranking changes here.
 */
import type { ProdRunRecord } from '../admin/prod-runs';
import { SPECIALIST_TYPES, type SpecialistType } from '../agents/types';
import { InterviewSpecialistAgent, QuestionSelectorAgentV2 } from '../interview/agents';
import { aiSpecialistName, panelMember } from '../interview/labels';
import { pickQuestionsV2 } from '../interview/rules';
import type { InterviewQuestion, PanelMember, SpecialistTurn } from '../interview/types';
import type { AssistantCase, FollowupRound } from '../types/assistant';
import { FOLLOWUP_QUESTIONS, followupCaseText, followupRoundNumber, type FollowupCase } from './followup';

const SPECIALIST_TIMEOUT_MS = 90_000;
const SELECTOR_TIMEOUT_MS = 20_000;
const DEFAULT_PANEL: SpecialistType[] = ['geneticist', 'general-internist', 'neurologist', 'rheumatologist', 'immunologist'];

const isSpecialist = (t: string): t is SpecialistType => (SPECIALIST_TYPES as readonly string[]).includes(t);

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** The five AI specialists that made the report. */
export function reportPanel(run: ProdRunRecord): PanelMember[] {
  const selected = (run.analysisResult.pipelineMetadata?.specialistPool?.selected || []).map((s) => String(s).toLowerCase().replace(/[\s_]+/g, '-')).filter(isSpecialist);
  const types = selected.length >= 3 ? [...new Set(selected)].slice(0, 5) : DEFAULT_PANEL;
  return types.map(panelMember);
}

export function followupCase(run: ProdRunRecord, c: AssistantCase): FollowupCase {
  const pc = run.patientCase;
  const ranking = (run.refinedResult?.differentialDiagnoses || run.analysisResult.differentialDiagnoses || []).filter((d) => !d.expansionSource);
  return {
    age: String(pc.demographics?.age ?? ''),
    sex: String(pc.demographics?.sex ?? ''),
    history: pc.chiefComplaint?.description || '',
    labs: (pc.labResults || []).map((l) => ({ testName: String(l.testName), value: String(l.value), unit: l.unit ? String(l.unit) : undefined })),
    ranking: ranking.map((d) => ({ name: d.displayName || d.diagnosis, score: d.evidenceScore ?? d.confidenceScore ?? 0 })),
    gaps: (run.analysisResult.dataGaps || []).map((g) => g.description).filter(Boolean),
    additions: c.additions,
    followups: c.followups ?? [],
  };
}

export type FollowupEvent =
  | { type: 'round-started'; specialists: { by: string; label: string }[] }
  | { type: 'specialist-done'; by: string; label: string; questionCount: number; enough: boolean; focus?: string; leading?: SpecialistTurn['leading'] }
  | { type: 'specialist-failed'; by: string; label: string }
  | { type: 'choosing' };

/** Writes the next set. The caller saves it onto the case. */
export async function runFollowupRound(run: ProdRunRecord, c: AssistantCase, emit: (e: FollowupEvent) => void = () => {}): Promise<FollowupRound> {
  const started = Date.now();
  const n = (c.followups?.length ?? 0) + 1;
  const round = followupRoundNumber(n);
  const panel = reportPanel(run);
  const text = followupCaseText(followupCase(run, c));
  emit({ type: 'round-started', specialists: panel.map((p) => ({ by: p.type, label: p.label })) });

  const turns = await Promise.all(
    panel.map(async (member): Promise<SpecialistTurn> => {
      const t0 = Date.now();
      try {
        const turn = await withTimeout(
          new InterviewSpecialistAgent(member.type as SpecialistType, 'v2').execute({ type: member.type as SpecialistType, round, caseText: text, candidates: [], panelLeading: [], maxRounds: round + 1 }),
          SPECIALIST_TIMEOUT_MS,
          aiSpecialistName(member.type),
        );
        emit({ type: 'specialist-done', by: member.type, label: member.label, questionCount: turn.questions.length, enough: turn.enough, focus: turn.focus, leading: turn.leading });
        return turn;
      } catch (err: any) {
        emit({ type: 'specialist-failed', by: member.type, label: member.label });
        return { by: member.type, durationMs: Date.now() - t0, leading: [], questions: [], enough: false, error: String(err?.message || err).slice(0, 300) };
      }
    }),
  );
  if (turns.every((t) => t.error)) throw new Error(`no AI specialist could take its turn: ${turns[0]?.error}`);

  emit({ type: 'choosing' });
  const proposed = turns.flatMap((t) => t.questions);
  const before: InterviewQuestion[] = (c.followups ?? []).flatMap((r) => r.asked);
  let choice: { ids: string[]; groups: string[][] } = { ids: [], groups: [] };
  if (proposed.length > 1) {
    try {
      choice = await withTimeout(new QuestionSelectorAgentV2().execute({ caseText: text, proposed, asked: before, panelLeading: [], max: FOLLOWUP_QUESTIONS }), SELECTOR_TIMEOUT_MS, 'the question selector');
    } catch {
      // The rules in pickQuestionsV2 still hold without the selector.
    }
  }
  const asked = pickQuestionsV2(turns, before, choice.ids, choice.groups, FOLLOWUP_QUESTIONS);
  return {
    n,
    at: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    specialists: turns.map((t) => ({ by: t.by, focus: t.focus, leading: t.leading, enough: t.enough, failed: t.error ? true : undefined })),
    asked,
    answers: [],
  };
}
