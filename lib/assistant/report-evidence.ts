/**
 * "What published sources say": the lookup step of the report itself.
 *
 * The ranking stages and the report writer have no access to the literature,
 * and a fluent sentence from a model's memory about a gene variant or an
 * outcome can be wrong in a way the reader cannot detect. This step uses the
 * assistant's machinery (plan → look up → write → code check → second-model
 * check, see answer.ts) to state what looked-up sources say about any gene
 * variant the person named and about the first-ranked condition. Only
 * statements that pass both checks are kept, each with its source.
 *
 * It never touches the ranking. If anything fails the report simply has no
 * such section.
 */
import type { DiagnosisHypothesis, PatientCase, SourcedFindings } from '../types';
import type { RecordItem } from '../types/assistant';
import { answerQuestion } from './answer';

const REPORT_QUESTION =
  'For the written report, using only looked-up sources: (1) if a specific gene variant is named in this person\'s history, what has been published about people who have that exact variant, including whether mild and severe courses have both been described; (2) for the first-ranked condition, how it is confirmed, what its usual course is, and what treatment exists; (3) any direct question the person asked in their history that sources can answer.';

export async function sourcedFindingsForReport(
  patientCase: PatientCase,
  ranking: DiagnosisHypothesis[],
): Promise<SourcedFindings | null> {
  const top = ranking.filter((d) => !d.expansionSource).slice(0, 5);
  if (top.length === 0) return null;
  // The writer gets the person's own words and the condition names only. The
  // panel's reasoning is left out on purpose: it can contain recalled claims
  // about studies and variants, which is exactly what this step replaces.
  const items: RecordItem[] = [];
  const add = (label: string, text: string) => {
    if (text.trim()) items.push({ id: `C${items.length + 1}`, label, text: text.trim() });
  };
  add('Your history, in your words', (patientCase.chiefComplaint?.description || '').slice(0, 6000));
  if (patientCase.labResults?.length) {
    add('Lab results you provided', patientCase.labResults.map((l) => `${l.testName}: ${l.value}${l.unit ? ` ${l.unit}` : ''}`).join('; '));
  }
  if (patientCase.patientHypothesis) add('What you suspected', patientCase.patientHypothesis);
  top.forEach((d, i) => add(`Report: number ${i + 1} on your list, ${d.displayName || d.diagnosis}`, `Ranked ${i + 1}.`));

  const answer = await answerQuestion({ question: REPORT_QUESTION, record: items, history: [], mode: 'report' });
  const statements = (answer.statements || [])
    .filter((s) => (s.kind === 'condition' && s.cites.length > 0) || s.kind === 'not-established')
    // A line about something that was simply absent ("no gene variant is named…") is noise in a report.
    .filter((s) => !(s.kind === 'not-established' && /\bno (specific )?(gene )?variant (is|was) named\b|\b(contains|asked) no (direct )?questions\b/i.test(s.text)))
    .map((s) => ({ kind: s.kind as 'condition' | 'not-established', text: s.text, cites: s.cites }));
  // Nothing sourced at all: no section (a list of "not established" lines alone helps no one).
  if (!statements.some((s) => s.kind === 'condition')) return null;
  const cited = new Set(statements.flatMap((s) => s.cites));
  return {
    generatedAt: answer.at,
    condition: top[0].displayName || top[0].diagnosis,
    statements,
    sources: (answer.sources || [])
      .filter((s) => cited.has(s.id))
      .map((s) => ({ id: s.id, kind: s.kind, sourceName: s.sourceName, title: s.title, url: s.url, date: s.date })),
    lookups: (answer.lookups || []).map((l) => ({ kind: l.kind, query: l.query, results: l.results, ...(l.error ? { error: l.error } : {}) })),
    durationMs: answer.durationMs || 0,
  };
}
