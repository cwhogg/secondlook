/**
 * Runs an interview on the server: the first read and panel choice, each
 * round of specialist questions, and the write-up at the end.
 *
 * The analysis is not touched. The panel is chosen with the existing triage
 * (lib/agents/triage-agent.ts) called as it is; everything else here is new
 * code that sits in front of the analysis.
 *
 * What goes to the browser is only what `publicRound` returns: the questions
 * kept, each specialist's state, and (behind a switch) its leading
 * possibilities. A specialist's full reply stays in the record.
 */
import { TriageAgent } from '../agents/triage-agent';
import { selectV17Specialists } from '../agents/specialist-v17';
import { rerankCandidatesForSpecialty } from '../agents/specialty-reference/kb-rerank';
import { SPECIALIST_TYPES, type SpecialistType } from '../agents/types';
import { composeAge } from '../age';
import type { DiseaseMatch, PatientCase } from '../types';
import { FirstReadAgent, InterviewSpecialistAgent, QuestionSelectorAgent } from './agents';
import { compileInterview, type CompiledInterview } from './compile';
import { aiSpecialistName, panelMember, specialistLabel } from './labels';
import { anotherRound, distinctWants, MAX_ROUNDS, pickQuestions, QUESTIONS_PER_ROUND } from './rules';
import type { InterviewAnswer, InterviewQuestion, InterviewRecord, InterviewRound, PanelMember, PublicRound, SpecialistTurn } from './types';

/** Showing each specialist's leading possibilities between rounds. On unless switched off. */
export const showPossibilities = () => process.env.INTERVIEW_POSSIBILITIES !== 'off';

/** One specialist gets this long before its turn is dropped from the round. */
const SPECIALIST_TIMEOUT_MS = 90_000;
const SELECTOR_TIMEOUT_MS = 20_000;
const FALLBACK_PANEL: SpecialistType[] = ['geneticist', 'general-internist', 'neurologist', 'rheumatologist', 'immunologist'];

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const isSpecialist = (t: string): t is SpecialistType => (SPECIALIST_TYPES as readonly string[]).includes(t);

// ------------------------------------------------------------------ the case, as text

const ONSET: Record<string, string> = {
  'less-1-month': 'less than a month ago',
  '1-3-months': '1 to 3 months ago',
  '3-6-months': '3 to 6 months ago',
  '6-12-months': '6 to 12 months ago',
  '1-2-years': '1 to 2 years ago',
  'more-2-years': 'more than 2 years ago',
};
const AFFECT = ['a little', 'some', 'a lot', 'cannot do normal things'];

export function allQuestions(record: InterviewRecord): InterviewQuestion[] {
  return record.rounds.flatMap((r) => r.asked);
}
export function allAnswers(record: InterviewRecord): InterviewAnswer[] {
  return record.rounds.flatMap((r) => r.answers);
}

/** Everything known so far, laid out for a model to read. */
export function caseText(record: InterviewRecord): string {
  const o = record.openingAnswers;
  const lines: string[] = ['PATIENT'];
  lines.push(`Age: ${o.age ? composeAge(o.age, o.ageUnit ?? 'years') : 'not given'}. Sex at birth: ${o.sex ?? 'not given'}.`);
  if (o.onset && ONSET[o.onset]) lines.push(`Began: ${ONSET[o.onset]}.`);
  if (typeof o.affect === 'number' && AFFECT[o.affect]) lines.push(`Effect on daily life: ${AFFECT[o.affect]}.`);
  lines.push('', 'IN THE PATIENT’S OWN WORDS', `"""${record.opening.trim() || '(nothing written; see documents)'}"""`);
  if (o.tailored?.answer) lines.push('', `Asked "${o.tailored.question}", the patient answered: ${o.tailored.answer}`);

  const latest = new Map<string, InterviewAnswer>();
  for (const a of allAnswers(record)) latest.set(a.qid, a);
  const answered = allQuestions(record).filter((q) => latest.has(q.id));
  if (answered.length) {
    lines.push('', 'QUESTIONS ALREADY ASKED, AND THE ANSWERS');
    for (const q of answered) {
      const a = latest.get(q.id)!;
      const said = a.value === 'choice' ? a.choice : a.value === 'text' ? '' : a.value === 'unsure' ? 'not sure' : a.value;
      lines.push(`- (${aiSpecialistName(q.by)}) ${q.text} -> ${[said, a.text?.trim()].filter(Boolean).join('. ')}`);
    }
  }
  const unanswered = allQuestions(record).filter((q) => !latest.has(q.id));
  if (unanswered.length) {
    lines.push('', 'ASKED BUT NOT ANSWERED (do not repeat)');
    for (const q of unanswered) lines.push(`- ${q.text}`);
  }
  if (record.documents.length) {
    lines.push('', 'DOCUMENTS THE PATIENT ADDED');
    for (const d of record.documents) {
      if (d.labs?.length) {
        lines.push(`${d.name} (lab values):`);
        for (const l of d.labs.slice(0, 60)) lines.push(`  ${l.testName}: ${l.value}${l.unit ? ` ${l.unit}` : ''}${l.flag ? ` (${l.flag})` : ''}`);
      }
      if (d.text?.trim()) lines.push(`${d.name}:`, `"""${d.text.trim().slice(0, 6000)}"""`);
    }
  }
  return lines.join('\n');
}

function candidateLine(m: DiseaseMatch): string {
  const d = m.disease;
  const features = [...(d.symptoms?.pathognomonic ?? []), ...(d.symptoms?.common ?? [])].map((s) => s.symptomName).filter(Boolean).slice(0, 6);
  const tests = [...(d.keyFindings?.laboratory ?? []), ...(d.keyFindings?.genetic ?? [])].slice(0, 2);
  return `${d.name}${features.length ? ` — typical features: ${features.join('; ')}` : ''}${tests.length ? ` — key tests: ${tests.join('; ')}` : ''}`.slice(0, 420);
}

// ------------------------------------------------------------------ first read and panel

/**
 * Reads the opening words (and any documents), then chooses the panel with
 * the existing triage. Needs the age and sex. On any failure a default panel
 * is used and the reason is recorded, so the interview can still go on.
 */
export async function choosePanel(record: InterviewRecord): Promise<{ panel: PanelMember[]; tailored: { question: string; options: string[] } | null }> {
  const o = record.openingAnswers;
  const docText = record.documents.map((d) => d.text?.trim()).filter(Boolean).join('\n\n');
  const readable = [record.opening.trim(), docText].filter(Boolean).join('\n\n');
  let tailored: { question: string; options: string[] } | null = null;
  let types: SpecialistType[] = FALLBACK_PANEL;
  try {
    const first = await new FirstReadAgent().execute(readable || 'Nothing written yet.');
    tailored = first.tailored;
    const patientCase: PatientCase = {
      demographics: { age: composeAge(o.age ?? '', o.ageUnit ?? 'years'), sex: o.sex ?? 'other' },
      chiefComplaint: { description: readable, duration: o.onset, bodyRegions: [] },
      symptoms: first.symptoms.map((s) => ({
        originalPhrase: s.originalPhrase,
        medicalTerm: s.medicalTerm,
        bodyPart: s.bodyPart,
        umlsConcepts: [],
        selectedConcept: null,
        confidence: 0.5,
        confirmed: false,
        mappingError: false,
        feedbackStatus: 'none' as const,
      })),
      excludedFindings: first.excluded,
      labResults: record.documents.flatMap((d) => d.labs ?? []) as unknown as PatientCase['labResults'],
      symptomPatterns: null,
      patientHypothesis: null,
      medicalHistory: { currentMedications: [], pastMedicalHistory: [], familyHistory: [], recentTests: [], medicalCare: '', testingHistory: [] },
    };
    if (patientCase.symptoms.length === 0) throw new Error('nothing to triage in the opening words');
    const triage = await new TriageAgent().execute({ patientCase });
    types = selectV17Specialists(triage.relevantSpecialties);
    record.firstRead = {
      symptoms: first.symptoms.map((s) => ({ originalPhrase: s.originalPhrase, medicalTerm: s.medicalTerm })),
      excluded: first.excluded,
      bodySystems: triage.bodySystems,
      acuity: triage.acuityLevel,
      durationMs: first.durationMs + triage.durationMs,
    };
    // The general internist is given no reference-library conditions, as in the analysis.
    record.candidates = Object.fromEntries(
      types.filter((t) => t !== 'general-internist').map((t) => [t, rerankCandidatesForSpecialty(triage.candidateDiseases, t).slice(0, 8).map(candidateLine)]),
    );
    delete record.panelError;
  } catch (err: any) {
    record.panelError = String(err?.message || err).slice(0, 300);
    record.candidates = {};
  }
  record.panel = types.map(panelMember);
  return { panel: record.panel, tailored };
}

// ------------------------------------------------------------------ a round

export type RoundEvent =
  | { type: 'round-started'; round: number; specialists: { by: string; label: string }[] }
  | { type: 'specialist-done'; by: string; label: string; durationMs: number; questionCount: number; enough: boolean; focus?: string; leading?: SpecialistTurn['leading'] }
  | { type: 'specialist-failed'; by: string; label: string }
  | { type: 'choosing' };

export function publicRound(record: InterviewRecord, round: InterviewRound): PublicRound {
  const possibilities = showPossibilities();
  return {
    round: round.round,
    questions: round.asked.map(({ separates: _separates, ...q }) => q),
    specialists: round.turns.map((t) => ({
      by: t.by,
      label: specialistLabel(t.by),
      focus: t.focus,
      questionCount: round.asked.filter((q) => q.by === t.by).length,
      enough: t.enough,
      failed: !!t.error || undefined,
      leading: possibilities && !t.error ? t.leading : undefined,
    })),
    wants: distinctWants(round.turns.map((t) => t.wantsDocument).filter((w): w is string => !!w)),
    moreRounds: anotherRound(round.round, round.turns),
  };
}

/**
 * Runs round `n`: every specialist on the panel takes a turn in parallel,
 * then the selector keeps up to five questions. Events are reported as they
 * happen so a waiting screen can show real states. The round is added to the
 * record; the caller saves it.
 */
export async function runRound(record: InterviewRecord, n: number, emit: (e: RoundEvent) => void = () => {}): Promise<InterviewRound> {
  if (n < 1 || n > MAX_ROUNDS) throw new Error(`no round ${n}`);
  if (record.panel.length === 0) throw new Error('the panel has not been chosen');
  const started = Date.now();
  const text = caseText(record);
  emit({ type: 'round-started', round: n, specialists: record.panel.map((p) => ({ by: p.type, label: p.label })) });

  const turns = await Promise.all(
    record.panel.map(async (member): Promise<SpecialistTurn> => {
      const t0 = Date.now();
      try {
        if (!isSpecialist(member.type)) throw new Error(`unknown specialist ${member.type}`);
        const turn = await withTimeout(
          new InterviewSpecialistAgent(member.type).execute({ type: member.type, round: n, caseText: text, candidates: record.candidates?.[member.type] ?? [] }),
          SPECIALIST_TIMEOUT_MS,
          aiSpecialistName(member.type),
        );
        emit({ type: 'specialist-done', by: member.type, label: member.label, durationMs: Date.now() - t0, questionCount: turn.questions.length, enough: turn.enough, focus: turn.focus, leading: showPossibilities() ? turn.leading : undefined });
        return turn;
      } catch (err: any) {
        emit({ type: 'specialist-failed', by: member.type, label: member.label });
        return { by: member.type, durationMs: Date.now() - t0, leading: [], questions: [], enough: false, error: String(err?.message || err).slice(0, 300) };
      }
    }),
  );

  emit({ type: 'choosing' });
  const proposed = turns.flatMap((t) => t.questions);
  let preferred: string[] = [];
  if (proposed.length > QUESTIONS_PER_ROUND) {
    try {
      preferred = await withTimeout(new QuestionSelectorAgent().execute({ caseText: text, proposed, max: QUESTIONS_PER_ROUND }), SELECTOR_TIMEOUT_MS, 'the question selector');
    } catch {
      preferred = []; // fall back to taking turns between specialists
    }
  }
  const round: InterviewRound = {
    round: n,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    turns,
    asked: pickQuestions(turns, allQuestions(record), preferred),
    answers: [],
  };
  record.rounds = [...record.rounds.filter((r) => r.round !== n), round].sort((a, b) => a.round - b.round);
  return round;
}

// ------------------------------------------------------------------ the end

export function compileRecord(record: InterviewRecord): CompiledInterview {
  return compileInterview({
    opening: record.opening,
    openingAnswers: record.openingAnswers,
    questions: allQuestions(record),
    answers: allAnswers(record),
    documents: record.documents,
  });
}
