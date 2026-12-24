/**
 * Answering one question about a saved report.
 *
 *   1. plan     which lookups this question needs (short medical search terms)
 *   2. look up  ClinVar / PubMed / ClinicalTrials.gov / FDA labels / knowledge base
 *   3. write    short statements, each citing the item it came from
 *   4. check    code: provenance rules (checks.ts)
 *   5. check    a second model reads each statement against what it cites
 *
 * A statement that fails either check is removed before the visitor sees
 * the answer, and kept in the log so the miss rate can be measured. The
 * second check is a model checking a model: it will miss some errors.
 */
import { randomUUID } from 'crypto';
import { callAnthropic } from '../anthropic';
import { BaseAgent } from '../agents/base-agent';
import { MODELS } from '../models';
import type {
  AssistantMessage,
  RecordItem,
  RemovedStatement,
  SourceItem,
  SourceKind,
  Statement,
  StatementKind,
} from '../types/assistant';
import { codeCheck } from './checks';
import { runLookups, type LookupRequest } from './sources';

const KINDS: SourceKind[] = ['clinvar', 'pubmed', 'litvar', 'medlineplus', 'clinicaltrials', 'fda', 'knowledge-base'];
const MAX_LOOKUPS = 6;

const PLANNER_PROMPT = `You decide which reference lookups are needed to answer a question from a person about their SecondLook report (a ranked list of possible rare and complex conditions, written for discussion with their doctor).

Available lookups, each takes ONE short search term:
- "clinvar": a gene and variant, e.g. "FKRP[gene] AND A455D" or "GLA[gene] AND N215S". Use whenever a specific gene variant is named in the question or the record.
- "litvar": a gene symbol and a variant and nothing else, e.g. "FKRP A455D" or "GLA N215S", or an rsID. Finds the papers that mention that exact variant. Use together with "clinvar" whenever a specific gene variant is named.
- "pubmed": published literature, e.g. "limb-girdle muscular dystrophy R9 prognosis" or "myasthenia gravis ice pack test accuracy". Use for prognosis, natural history, how a test performs, how common something is, diagnosis and treatment evidence. Use two to four words: the condition and ONE aspect (PubMed needs every word to match, so longer terms find nothing). Ask separate lookups for separate aspects. Guidelines, GeneReviews chapters and reviews are returned ahead of single studies.
- "medlineplus": a condition name, e.g. "Fabry disease". A plain-language description from the U.S. National Library of Medicine. Use when the person asks what a condition is or how it is inherited.
- "clinicaltrials": a condition name, to find trials that are recruiting.
- "fda": a condition or drug name, to find FDA-approved drug labels.
- "knowledge-base": a condition name, for its diagnostic criteria and prevalence estimate.

Rules:
- Search terms are medical terms only. Never copy the person's sentences, age, or anything that describes them personally.
- At most ${MAX_LOOKUPS} lookups. Prefer fewer, well-aimed ones. Use the exact condition names from the report.
- A question only about what the report or the person's own record says needs no lookup: return an empty list.
- Any question about outcome, life expectancy, progression, how common, how accurate a test is, treatment or trials needs lookups.

Return JSON only: {"lookups":[{"kind":"pubmed","query":"..."}]}`;

const WRITER_PROMPT = `You are the SecondLook assistant. A person is asking about their own SecondLook report. You answer in one voice, in plain language, and you only say what you can point to.

You are given:
- RECORD ITEMS (C1, C2, …): what the person entered and what their report says. The report was written by a panel of specialist reviewers; where an item names a panel member, refer to them by role, for example "the neurologist on your panel noted…".
- LOOKUP RESULTS (S1, S2, …): reference material fetched for this question, with source and date.
- LOOKUPS MADE: what was searched and how many results came back.

Write your answer as a list of short statements. Each statement is one or two sentences and has a kind:
- "case": about this person's record or report. It must cite the record items it comes from (C…). Never cite S items.
- "condition": a fact about a condition, gene variant, test, treatment or trial. It must cite the lookup result it comes from (S…). Say what kind of source it is when that matters (one study, a drug label, a registry entry).
- "not-established": when the question needs a figure, an outcome, a treatment status or a variant-specific fact and NO lookup result provides it. Say plainly that it is not established in the sources searched, and name what was searched. Do not fill the gap from memory.
- "general": a sentence with no factual claim, such as who to ask or what to bring to an appointment. No numbers, no claims about outcome or treatment.

Hard rules:
- Never state anything about a condition, variant, test or treatment from memory. If it is not in a lookup result, it is "not-established".
- Every number you write must appear in an item you cite.
- Each lookup result states its source type. Rely first on a guideline, a GeneReviews chapter, a systematic review or a review; use a single study or a case report only when nothing stronger covers the point, and say that it is one study or one case.
- Do not present a single study as settled fact. Do not generalise a study's finding beyond what its abstract says.
- Report a source's result whole. If the cited text gives both a benefit and a harm of a treatment, or both a favourable and an unfavourable finding, give both. Never report only the part that points one way.
- Write about what the sources say, not about the search: do not remark that a text was cut short or that an abstract leaves something out. (What the authors themselves say is missing, for example that side effects were rarely reported, is a finding and can be stated.)
- A case report or small case series shows what happened to a few people. Do not use it to describe how well a treatment works or how safe it is in general: say how many people it describes and what happened to them, the benefit and the harm both.
- FDA drug-label results are labels that mention the search term. They are not a complete list of treatments, and a label is not a recommendation. Write "the labels found include…"; never say or imply that the drugs found are the only or the main treatments. Say a drug is approved only when a drug-label result says so, never because a paper mentions the drug.
- A ClinVar entry says whether a variant causes disease. It does not say how severe the disease will be; never infer severity from it.
- The criteria-fit score in the report is not a probability. Never call it a chance or likelihood.
- Never say the person has a condition. The report lists possibilities to discuss with their doctor.
- Never tell the person to start, stop or change a medicine or to skip care. For urgent symptoms, point to the report's urgent-care signs (a "case" statement citing that item).
- Answer the question asked. 3 to 8 statements. No headings, no lists inside a statement, no markdown.
- If the question is not about their health or their report, write one "general" statement saying what you can help with.

Return JSON only: {"statements":[{"kind":"case","text":"...","cites":["C3"]}]}`;

const REPORT_MODE_RULES = `THIS ANSWER IS PRINTED IN THE WRITTEN REPORT, under the heading "What published sources say". Extra rules for it:
- Write only "condition" and "not-established" statements. No "case" and no "general" statements. 4 to 8 statements.
- If the person's history names a specific gene variant, start with what has been published about people who have that exact variant: how many people, in how many studies, and what course they had. If only severe cases, or only mild cases, have been published, say so plainly, and say that published cases may not represent everyone who has the variant. If nothing was found about the exact variant, write a "not-established" statement saying so.
- Then cover the first-ranked condition from the strongest source types found: how it is confirmed, its usual course, and current treatment.
- For treatment, say first what the guideline and GeneReviews results found recommend. A finding about a treatment that those results do not cover is research on that treatment, not standard care: present it that way, with the type of study, and never as something recommended.
- If the person asked direct questions in their history, cover those that the lookup results can answer; for the rest, one "not-established" statement.
- State what the sources say plainly and without softening or strengthening it. Do not predict this person's own outcome.
- Do not use or repeat any claim about studies, outcomes or variants that appears in the record; only lookup results count.
- Do not write statements about what was not asked or not present (for example that no gene variant was named, or that the person asked no questions). Say nothing about those.`;

const CHECKER_PROMPT = `You are checking an answer written for a patient. For each numbered statement you are given the statement and the exact text of the items it cites. Decide whether the cited text supports the statement.

A statement is supported only if everything it asserts is stated in, or follows directly from, the cited text. It is NOT supported if it adds a fact, a number, a degree of certainty, a cause, an outcome or a recommendation that the cited text does not contain, or if it generalises beyond what the cited text says (for example turning one study's finding into a general rule, or reading disease severity from a variant classification).

A statement is also NOT supported if it is one-sided: it reports only part of a result when the same cited text gives another part that changes the picture (for example a treatment's harms without saying that the same patients improved, or its benefit without the harm the text reports), or if it presents what happened to a few patients in a case report as how a treatment performs in general.

Describing a condition on the person's report as a possibility to discuss with their doctor is standing wording, not a claim. Do not mark a statement not supported for that wording alone.

Be strict. When in doubt, mark it not supported.

Return JSON only: {"verdicts":[{"n":1,"supported":true,"reason":"short reason"}]}`;

class AssistantChecker extends BaseAgent {
  constructor() {
    // The limit covers the model's reasoning as well as its verdicts.
    super({ name: 'assistant-checker', model: MODELS.assistantChecker, temperature: 0, maxTokens: 8000, reasoningEffort: 'low', systemPrompt: CHECKER_PROMPT });
  }
  run(prompt: string) {
    return this.callPlain(prompt);
  }
}

function itemBlock(items: { id: string; text: string }[], describe: (i: any) => string): string {
  return items.map((i) => `[${i.id}] ${describe(i)}\n${i.text}`).join('\n\n') || '(none)';
}

async function plan(question: string, about: string | undefined, record: RecordItem[]): Promise<LookupRequest[]> {
  // The planner needs the condition names and any variant the person mentioned, not the whole record.
  const context = record
    .filter((r) => /^Report: number|^Your history|^What you suspected|^You added/.test(r.label))
    .map((r) => `[${r.label}] ${r.text.slice(0, r.label.startsWith('Report') ? 260 : 1500)}`)
    .join('\n');
  try {
    const res = await callAnthropic({
      model: MODELS.assistantPlanner,
      systemPrompt: PLANNER_PROMPT,
      userPrompt: `QUESTION: ${question}${about ? `\nASKED ABOUT: ${about}` : ''}\n\nRECORD (for condition names and any gene variant):\n${context}`,
      maxTokens: 700,
    });
    const list = Array.isArray(res.content?.lookups) ? res.content.lookups : [];
    return list
      .filter((l: any) => KINDS.includes(l?.kind) && typeof l?.query === 'string' && l.query.trim().length >= 3)
      .slice(0, MAX_LOOKUPS)
      .map((l: any) => ({ kind: l.kind as SourceKind, query: l.query.trim().slice(0, 120) }));
  } catch (err: any) {
    console.warn('[assistant] planner failed; answering from the record only:', err?.message);
    return [];
  }
}

export interface AnswerInput {
  question: string;
  /** What an "Ask about this" button attached, e.g. "Recommended test: Alpha-galactosidase A enzyme assay". */
  about?: string;
  record: RecordItem[];
  /** Earlier turns, oldest first, as plain text. */
  history: { role: 'user' | 'assistant'; text: string }[];
  onStatus?: (text: string) => void;
  /** 'report': the answer is printed in the report itself (see report-evidence.ts). */
  mode?: 'report';
}

export async function answerQuestion(input: AnswerInput): Promise<AssistantMessage> {
  const started = Date.now();
  const { question, about, record, history, onStatus, mode } = input;

  onStatus?.('Working out what to look up…');
  const requests = await plan(question, about, record);

  let sources: SourceItem[] = [];
  let lookups: AssistantMessage['lookups'] = [];
  if (requests.length > 0) {
    const names: Record<SourceKind, string> = { clinvar: 'ClinVar', pubmed: 'PubMed', litvar: 'LitVar2', medlineplus: 'MedlinePlus', clinicaltrials: 'ClinicalTrials.gov', fda: 'FDA drug labels', 'knowledge-base': 'the knowledge base' };
    onStatus?.(`Looking up ${[...new Set(requests.map((r) => names[r.kind]))].join(', ')}…`);
    const result = await runLookups(requests);
    sources = result.sources;
    lookups = result.log;
  }

  onStatus?.('Writing the answer…');
  const tail = history.slice(-6).map((h) => `${h.role === 'user' ? 'PERSON' : 'ASSISTANT'}: ${h.text.slice(0, 600)}`).join('\n');
  const written = await callAnthropic({
    model: MODELS.assistantWriter,
    systemPrompt: WRITER_PROMPT,
    userPrompt: [
      tail ? `EARLIER IN THIS CONVERSATION:\n${tail}` : '',
      `QUESTION: ${question}`,
      about ? `ASKED ABOUT THIS PART OF THE REPORT: ${about}` : '',
      mode === 'report' ? REPORT_MODE_RULES : '',
      `RECORD ITEMS:\n${itemBlock(record, (r: RecordItem) => r.label)}`,
      `LOOKUP RESULTS:\n${itemBlock(sources, (s: SourceItem) => `${s.sourceName}${s.date ? `, ${s.date}` : ''}: ${s.title}`)}`,
      `LOOKUPS MADE:\n${(lookups || []).map((l) => `${l.kind}: "${l.query}" → ${l.error ? 'failed' : `${l.results} result(s)`}`).join('\n') || '(none)'}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    maxTokens: 3000,
  });
  const allowed: StatementKind[] = ['case', 'condition', 'not-established', 'general'];
  const drafted: Statement[] = (Array.isArray(written.content?.statements) ? written.content.statements : [])
    .filter((s: any) => allowed.includes(s?.kind) && typeof s?.text === 'string')
    .map((s: any) => ({ kind: s.kind, text: s.text, cites: Array.isArray(s.cites) ? s.cites.map(String) : [] }));
  if (drafted.length === 0) throw new Error('the assistant returned no usable answer');

  // Check 1: provenance rules, in code.
  const first = codeCheck(drafted, record, sources);
  const removed: RemovedStatement[] = [...first.removed];

  // Check 2: a second model reads each factual statement against what it cites.
  let kept = first.kept;
  const factual = kept.filter((s) => s.kind === 'case' || s.kind === 'condition');
  if (factual.length > 0) {
    onStatus?.('Checking the answer against its sources…');
    const text = new Map<string, string>([
      ...record.map((r) => [r.id, `${r.label}: ${r.text}`] as [string, string]),
      ...sources.map((s) => [s.id, `${s.sourceName}${s.date ? ` (${s.date})` : ''}, ${s.title}: ${s.text}`] as [string, string]),
    ]);
    const prompt = factual
      .map((s, i) => `STATEMENT ${i + 1}: ${s.text}\nCITED TEXT:\n${s.cites.map((c) => `- ${text.get(c) || ''}`).join('\n')}`)
      .join('\n\n');
    const checked = await new AssistantChecker().run(prompt);
    const verdicts: any[] = Array.isArray(checked.content?.verdicts) ? checked.content.verdicts : [];
    if (verdicts.length === 0) throw new Error('the answer could not be checked');
    const rejected = new Map<Statement, string>();
    factual.forEach((s, i) => {
      const v = verdicts.find((x) => Number(x?.n) === i + 1);
      // A statement the checker did not rule on is treated as not supported.
      if (!v || v.supported !== true) rejected.set(s, String(v?.reason || 'the checker gave no verdict').slice(0, 200));
    });
    kept = kept.filter((s) => {
      const reason = rejected.get(s);
      if (reason === undefined) return true;
      removed.push({ ...s, removedBy: 'checker', reason });
      return false;
    });
  }

  // If the checks left nothing factual, say so plainly rather than show an empty answer.
  if (!kept.some((s) => s.kind === 'case' || s.kind === 'condition' || s.kind === 'not-established')) {
    const searched = (lookups || []).map((l) => `${l.kind} for "${l.query}"`).join('; ');
    kept = [
      {
        kind: 'not-established',
        text: `I could not find a sourced answer to that.${searched ? ` I searched ${searched}.` : ''} This is a good question to put to your specialist.`,
        cites: [],
      },
      ...kept.filter((s) => s.kind === 'general'),
    ];
  }

  const cited = new Set(kept.flatMap((s) => s.cites));
  return {
    id: `msg_${randomUUID()}`,
    role: 'assistant',
    at: new Date().toISOString(),
    statements: kept,
    recordItems: record.filter((r) => cited.has(r.id)).map((r) => ({ ...r, text: r.text.slice(0, 500) })),
    sources: sources.filter((s) => cited.has(s.id)).map((s) => ({ ...s, text: s.text.slice(0, 600) })),
    removed,
    lookups,
    durationMs: Date.now() - started,
  };
}
