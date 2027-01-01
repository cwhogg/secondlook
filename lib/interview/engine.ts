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
import { createHash } from 'crypto';
import { TriageAgent } from '../agents/triage-agent';
import { selectV17Specialists } from '../agents/specialist-v17';
import { rerankCandidatesForSpecialty } from '../agents/specialty-reference/kb-rerank';
import { SPECIALIST_TYPES, type SpecialistType } from '../agents/types';
import { composeAge } from '../age';
import type { DiseaseMatch, PatientCase } from '../types';
import { FirstReadAgent, type FirstRead, InterviewSpecialistAgent, QuestionSelectorAgent, QuestionSelectorAgentV2 } from './agents';
import { compileInterview, type CompiledInterview } from './compile';
import { aiSpecialistName, panelMember, specialistLabel } from './labels';
import { anotherRound, closingRoundNeeded, distinctWants, pickQuestions, pickQuestionsV2, questionsFor, repairRanking, roundsFor, type QuestionMode } from './rules';
import { getFirstRead, saveFirstRead } from './store';
import type { InterviewAnswer, InterviewQuestion, InterviewRecord, InterviewRound, PanelMember, PublicRound, SpecialistTurn } from './types';

/** Showing each specialist's leading possibilities between rounds. On unless switched off. */
export const showPossibilities = () => process.env.INTERVIEW_POSSIBILITIES !== 'off';

/**
 * Which question rules a new interview gets (lib/interview/rules.ts).
 * INTERVIEW_QUESTIONS: unset or anything else = v1 for everyone; "v2" = v2 for
 * everyone; "split" = half and half, chosen at random per interview, so the
 * two can be compared on real visitors. Outside production a caller may ask
 * for one by name (the simulator does).
 */
export function chooseMode(requested?: QuestionMode): QuestionMode {
  if (requested && process.env.VERCEL_ENV !== 'production') return requested;
  const setting = process.env.INTERVIEW_QUESTIONS;
  if (setting === 'v2') return 'v2';
  if (setting === 'split') return Math.random() < 0.5 ? 'v2' : 'v1';
  return 'v1';
}
export const modeOf = (record: InterviewRecord): QuestionMode => (record.mode === 'v2' ? 'v2' : 'v1');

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

/** What the first read is given: the opening words, then the text of any documents. */
function openingText(record: Pick<InterviewRecord, 'opening' | 'documents'>): string {
  const docText = record.documents.map((d) => d.text?.trim()).filter(Boolean).join('\n\n');
  return [record.opening.trim(), docText].filter(Boolean).join('\n\n');
}

const fingerprint = (text: string) => createHash('sha256').update(text).digest('hex');

/**
 * Reads the opening words ahead of time, while the visitor answers the age
 * and sex question, and keeps the result for `choosePanel`. `ownWords` is
 * what a visitor who came in with documents added on the way in; the panel
 * request sends the same words. Returns null when there is nothing to read.
 */
export async function readOpeningAhead(record: InterviewRecord, ownWords?: string): Promise<FirstRead | null> {
  const readable = openingText({ opening: ownWords?.trim() || record.opening, documents: record.documents });
  if (!readable) return null;
  // Asked again for the same words (a reload): the read already made is returned.
  const kept = await getFirstRead(record.id).catch(() => null);
  if (kept && kept.text === fingerprint(readable)) return kept.read;
  const read = await new FirstReadAgent().execute(readable);
  await saveFirstRead(record.id, { text: fingerprint(readable), read });
  return read;
}

/**
 * The existing triage, unchanged, that also hands over the specialist
 * ranking the moment the model returns it. Inside the triage step the
 * ranking is followed by the reference look-up, which the panel does not
 * depend on, so the five names can be shown without waiting for it.
 */
class ReportingTriageAgent extends TriageAgent {
  constructor(private readonly onRanking: (raw: unknown) => void) {
    super();
  }

  protected async callWithTools(userPrompt: string, tools: any[], toolChoice: any) {
    const result = await super.callWithTools(userPrompt, tools, toolChoice);
    try {
      this.onRanking(result.content?.specialistRelevanceRanking);
    } catch {
      /* showing the panel early is a convenience; the triage goes on */
    }
    return result;
  }
}

export interface PanelChoice {
  panel: PanelMember[];
  tailored: { question: string; options: string[] } | null;
}

/**
 * Reads the opening words (and any documents), then chooses the panel with
 * the existing triage. Needs the age and sex. On any failure a default panel
 * is used and the reason is recorded, so the interview can still go on.
 *
 * `onChosen` is called once, as soon as the five are known and before the
 * reference look-up has finished. The record is complete only when this
 * function returns.
 */
export async function choosePanel(record: InterviewRecord, onChosen?: (choice: PanelChoice) => void): Promise<PanelChoice> {
  const o = record.openingAnswers;
  const readable = openingText(record);
  let tailored: { question: string; options: string[] } | null = null;
  let types: SpecialistType[] = FALLBACK_PANEL;
  const shown: { types?: SpecialistType[] } = {};
  try {
    // Usually already read while the age and sex were being answered.
    const ahead = readable ? await getFirstRead(record.id).catch(() => null) : null;
    const first = ahead && ahead.text === fingerprint(readable) ? ahead.read : await new FirstReadAgent().execute(readable || 'Nothing written yet.');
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
    const triage = await new ReportingTriageAgent((raw) => {
      shown.types = selectV17Specialists(repairRanking(raw, SPECIALIST_TYPES) as SpecialistType[]);
      onChosen?.({ panel: shown.types.map(panelMember), tailored });
    }).execute({ patientCase });
    types = selectV17Specialists(triage.relevantSpecialties);
    if (shown.types && shown.types.join() !== types.join()) console.warn(`[interview ${record.id}] the panel shown early (${shown.types.join()}) differs from the triage result (${types.join()})`);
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
    // A panel the visitor has already been shown is kept, without reference conditions.
    if (shown.types) types = shown.types;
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

/**
 * What the whole panel was considering in the round before `round`, one line
 * per condition, most likely first. Under v2 each AI specialist is shown this
 * from round 2, so a rare condition one of them raised can be asked about by
 * the others.
 */
export function panelLeading(record: InterviewRecord, round: number): string[] {
  const previous = record.rounds.find((r) => r.round === round - 1);
  if (!previous) return [];
  const merged = new Map<string, { name: string; top: number; by: Set<string> }>();
  for (const t of previous.turns) {
    for (const p of t.leading) {
      const key = p.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (!key) continue;
      const entry = merged.get(key) ?? { name: p.name, top: 0, by: new Set<string>() };
      entry.top = Math.max(entry.top, p.likelihood);
      entry.by.add(aiSpecialistName(t.by));
      merged.set(key, entry);
    }
  }
  return [...merged.values()].sort((a, b) => b.top - a.top).map((e) => `${e.name} (raised by ${[...e.by].join(', ')}; likelihood up to ${e.top})`);
}

export function publicRound(record: InterviewRecord, round: InterviewRound): PublicRound {
  const possibilities = showPossibilities();
  return {
    round: round.round,
    // What a question is aimed at, and the condition it is about, stay in the record.
    questions: round.asked.map(({ separates: _separates, aim: _aim, target: _target, rare: _rare, topic: _topic, ...q }) => q),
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
    moreRounds: anotherRound(round.round, round.turns, modeOf(record)),
  };
}

/**
 * Runs round `n`: every specialist on the panel takes a turn in parallel,
 * then the selector keeps up to five questions. Events are reported as they
 * happen so a waiting screen can show real states. The round is added to the
 * record; the caller saves it.
 */
export async function runRound(record: InterviewRecord, n: number, emit: (e: RoundEvent) => void = () => {}): Promise<InterviewRound> {
  const mode = modeOf(record);
  if (n < 1 || n > roundsFor(mode)) throw new Error(`no round ${n}`);
  if (record.panel.length === 0) throw new Error('the panel has not been chosen');
  const started = Date.now();
  const text = caseText(record);
  const considering = mode === 'v2' ? panelLeading(record, n) : [];
  emit({ type: 'round-started', round: n, specialists: record.panel.map((p) => ({ by: p.type, label: p.label })) });

  const turns = await Promise.all(
    record.panel.map(async (member): Promise<SpecialistTurn> => {
      const t0 = Date.now();
      try {
        if (!isSpecialist(member.type)) throw new Error(`unknown specialist ${member.type}`);
        const turn = await withTimeout(
          new InterviewSpecialistAgent(member.type, mode).execute({
            type: member.type,
            round: n,
            caseText: text,
            candidates: record.candidates?.[member.type] ?? [],
            panelLeading: considering,
            maxRounds: roundsFor(mode),
          }),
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
  const max = questionsFor(mode, n);
  const before = allQuestions(record);
  let asked: InterviewQuestion[];
  if (mode === 'v2') {
    // The third round asks nothing when the panel says it has what it needs.
    if (n >= 3 && !closingRoundNeeded(turns)) asked = [];
    else {
      let choice: { ids: string[]; groups: string[][] } = { ids: [], groups: [] };
      if (proposed.length > 1) {
        try {
          choice = await withTimeout(new QuestionSelectorAgentV2().execute({ caseText: text, proposed, asked: before, panelLeading: considering, max }), SELECTOR_TIMEOUT_MS, 'the question selector');
        } catch {
          // The rules in pickQuestionsV2 still hold without the selector: no repeated fact, rare rule-in questions first.
        }
      }
      asked = pickQuestionsV2(turns, before, choice.ids, choice.groups, max);
    }
  } else {
    let preferred: string[] = [];
    if (proposed.length > max) {
      try {
        preferred = await withTimeout(new QuestionSelectorAgent().execute({ caseText: text, proposed, max }), SELECTOR_TIMEOUT_MS, 'the question selector');
      } catch {
        preferred = []; // fall back to taking turns between specialists
      }
    }
    asked = pickQuestions(turns, before, preferred, max);
  }
  const round: InterviewRound = {
    round: n,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    turns,
    asked,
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
