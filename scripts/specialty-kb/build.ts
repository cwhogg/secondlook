/**
 * Builds the specialty knowledge bases (docs/specialist-knowledge-plan.md, 5.3).
 *
 *   node scripts/specialty-kb/run.cjs <step> --specialty <name|all> [--concurrency 5] [--max-leads N]
 *
 * Steps, each resumable (work already done is skipped):
 *   leads        a model proposes what to search for (search leads only, no medical content)
 *   sources      PubMed finds and ranks sources for each lead; the text is fetched from NCBI
 *   extract      a model writes items from the fetched text only; code checks every statement
 *   confirm      pass 1: the source is real and current, and Claude reads every statement against it
 *   doublecheck  pass 2: the record and text are fetched again (Europe PMC where it has them) and a
 *                model from another vendor reads every statement, without seeing pass 1
 *   repair       a statement or title a reviewer rejected is rewritten once from the source, using the
 *                objection, and both reviewers read it again; what is still rejected stays out
 *   publish      items confirmed twice are embedded and written to the private vector index;
 *                the summary page and source list are written to docs/specialist-knowledge/
 *   all          every step in order (replacement sources found in "confirm" are followed up)
 *   status       counts and cost so far
 *   record       one table across all specialties, written to docs/specialist-knowledge/build-record.md
 *
 * Working files hold copied source text, so they live under data/specialty-kb/,
 * which git ignores. Only source lists (names and identifiers) and summary
 * pages are written to docs/.
 */
import fs from 'fs';
import path from 'path';
import { callAnthropic } from '../../lib/anthropic';
import { fetchWithResilience } from '../../lib/llm-retry';
import { MODELS } from '../../lib/models';
import { SPECIALIST_TYPES } from '../../lib/agents/types';
import { SPECIALTY_REFERENCES } from '../../lib/agents/specialty-reference';
import { generateEmbeddings } from '../../lib/knowledge/embeddings';
import { codeCheckStatements, quoteInSource, sameTitle, statementProblem, tokens } from '../../lib/knowledge/specialty/checks';
import {
  ITEM_TYPES,
  ITEM_TYPE_LABEL,
  KnowledgeItemSchema,
  STATEMENT_ROLES,
  isPublishable,
  namespaceFor,
  toPublished,
  type Confirmation,
  type KnowledgeItem,
  type KnowledgeSource,
} from '../../lib/knowledge/specialty/schema';
import {
  CURRENCY_SYSTEM,
  EXTRACT_SYSTEM,
  LEAD_COUNTS,
  REVIEW_SYSTEM,
  SCOUT_SYSTEM,
  SELECT_SYSTEM,
  selectPrompt,
  currencyPrompt,
  extractPrompt,
  reviewPrompt,
  scoutPrompt,
  type Lead,
  type ReviewableItem,
  REPAIR_SYSTEM,
  repairPrompt,
  type RepairEntry,
} from './prompts';
import {
  candidatesForLead,
  europePmcRecord,
  fetchFromNcbi,
  fetchIndependently,
  possibleReplacements,
  pubmedAbstract,
  pubmedRecords,
  type PubmedRecord,
} from './sources';

const ROOT = process.cwd();
const DATA = path.join(ROOT, 'data', 'specialty-kb');
const DOCS = path.join(ROOT, 'docs', 'specialist-knowledge');
/** The general internist has no knowledge base (owner's decision, 2026-12-13). */
const SPECIALTIES = SPECIALIST_TYPES.filter((s) => s !== 'general-internist');
/** Longest source text given to a model, in characters (about 40,000 tokens). Longer texts are cut and the cut is logged. */
const MAX_TEXT = 160_000;
/** Thinking effort of the first reviewer. At the pipeline's default ('low') it accepted statements whose qualifiers had been dropped. */
const REVIEW_EFFORT = (process.env.KB_REVIEW_EFFORT as 'low' | 'medium' | 'high') || 'high';

// ---------- small helpers ----------

const args = process.argv.slice(2);
const flag = (name: string, fallback?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const STEP = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'status';
const CONCURRENCY = Number(flag('concurrency', '5'));
const MAX_LEADS = flag('max-leads') ? Number(flag('max-leads')) : undefined;

const dir = (sp: string, ...rest: string[]) => path.join(DATA, sp, ...rest);
const readJson = <T>(file: string, fallback: T): T => (fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as T) : fallback);
const writeJson = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 1));
};
const appendLine = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(value) + '\n');
};
const now = () => new Date().toISOString();

async function pool<T>(items: T[], n: number, fn: (item: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await fn(items[i], i);
      }
    }),
  );
}

// ---------- model calls, with a cost record ----------

/** Dollars per million tokens. Claude prices are the project's own estimates (lib/pipeline/budget.ts); gpt-6.2-sol is from OpenAI's model page, 2026-12-13. */
const PRICE: Record<string, { in: number; out: number }> = {
  'claude-opus-5-5': { in: 4, out: 20 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'gpt-6.2-sol': { in: 2, out: 10 },
  'gpt-6.3-astra': { in: 8, out: 40 },
};
function recordCost(sp: string, step: string, model: string, tokensIn: number, tokensOut: number) {
  const p = PRICE[model.replace(/-\d{4}-\d{2}-\d{2}$/, '')] || { in: 0, out: 0 };
  appendLine(dir(sp, 'cost.jsonl'), { at: now(), step, model, tokensIn, tokensOut, dollars: (tokensIn * p.in + tokensOut * p.out) / 1e6 });
}

async function claudeJson(sp: string, step: string, model: string, systemPrompt: string, userPrompt: string, maxTokens: number, effort?: 'low' | 'medium' | 'high'): Promise<any> {
  const r = await callAnthropic({ systemPrompt, userPrompt, maxTokens, model, ...(effort ? { effort, timeoutMs: 420_000 } : {}) });
  recordCost(sp, step, r.model, r.tokensIn, r.tokensOut);
  if (typeof r.content !== 'object' || r.content === null) throw new Error(`${step}: reply was not JSON`);
  return r.content;
}

async function openaiJson(sp: string, step: string, model: string, systemPrompt: string, userPrompt: string, maxTokens: number): Promise<any> {
  const res = await fetchWithResilience(
    'https://api.openai.com/v1/chat/completions',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        reasoning_effort: 'high',
        max_completion_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format: { type: 'json_object' },
      }),
    },
    { timeoutMs: 240_000, maxRetries: 3, label: `openai:${model}` },
  );
  if (!res.ok) throw new Error(`${step}: OpenAI ${res.status} ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  recordCost(sp, step, data.model || model, data.usage?.prompt_tokens || 0, data.usage?.completion_tokens || 0);
  return JSON.parse(data.choices?.[0]?.message?.content || '');
}

// ---------- working-file shapes ----------

interface SourceEntry {
  pmid: string;
  lead: Lead;
  record: PubmedRecord;
  /** Set when this source was added because a reviewer found it replaces another. */
  replaces?: string;
  state: 'queued' | 'fetched' | 'no-text';
  textKind?: 'full-text' | 'abstract';
  licence?: string;
  fetchedFrom?: string;
  fetchedAt?: string;
  textChars?: number;
  cutAt?: number;
}

interface WorkStatement {
  n: number;
  role: string;
  text: string;
  quote: string;
  /** Why the code check removed it (pass 1 text), if it did. */
  code?: string;
  p1?: { verdict: string; reason?: string };
  /** Why the code check removed it on the second fetch, if it did. */
  code2?: string;
  p2?: { verdict: string; reason?: string };
  /** Set by the repair step. `original` is kept when the statement was rewritten. */
  repair?: {
    at: string;
    outcome: 'rewritten' | 'dropped' | 'no-answer' | 'failed-code';
    reason?: string;
    original?: { text: string; quote: string; p1?: { verdict: string; reason?: string }; p2?: { verdict: string; reason?: string } };
  };
}
interface WorkItem {
  type: string;
  title: string;
  appliesTo: string[];
  statements: WorkStatement[];
  p1Title?: { ok: boolean; reason?: string };
  p2Title?: { ok: boolean; reason?: string };
  /** Set by the repair step when the title was rewritten. */
  titleRepair?: { at: string; original: string; p1Title?: { ok: boolean; reason?: string }; p2Title?: { ok: boolean; reason?: string } };
}
interface WorkFile {
  pmid: string;
  lead: Lead;
  source: KnowledgeSource;
  stage: 'extracted' | 'pass1' | 'pass2';
  extraction: { model: string; at: string; relevant: boolean; issuingBody: string };
  items: WorkItem[];
  pass1?: Confirmation & { replacedBy?: string; corrections?: string[] };
  pass2?: Confirmation & { replacedBy?: string };
  final?: KnowledgeItem[];
  /** Set once the repair step has handled this source (also when it had nothing to repair). */
  repair?: { at: string; model: string; statementsTried: number; statementsRewritten: number; statementsConfirmed: number; titlesTried: number; titlesConfirmed: number };
}

const sourcesFile = (sp: string) => dir(sp, 'sources.json');
const itemsFile = (sp: string, pmid: string) => dir(sp, 'items', `${pmid}.json`);
const textFile = (sp: string, pmid: string, pass: 1 | 2) => dir(sp, pass === 1 ? 'text' : 'text2', `${pmid}.txt`);
const log = (sp: string, entry: Record<string, unknown>) => appendLine(dir(sp, 'log.jsonl'), { at: now(), ...entry });

// ---------- step: leads ----------

async function stepLeads(sp: string) {
  const file = dir(sp, 'leads.json');
  if (fs.existsSync(file)) return;
  const ref = SPECIALTY_REFERENCES[sp as keyof typeof SPECIALTY_REFERENCES];
  const out = await claudeJson(sp, 'leads', MODELS.kbScout, SCOUT_SYSTEM, scoutPrompt(sp, ref), 8000);
  const leads: Lead[] = (out.leads || [])
    .filter((l: any) => l && l.kind in LEAD_COUNTS && typeof l.topic === 'string' && typeof l.query === 'string')
    .map((l: any) => ({ kind: l.kind, topic: l.topic.trim().slice(0, 120), query: l.query.replace(/["\[\]()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) }))
    .filter((l: Lead) => l.query.split(' ').length >= 2);
  if (leads.length < 20) throw new Error(`${sp}: the scout returned only ${leads.length} usable leads`);
  writeJson(file, leads);
  console.log(`[${sp}] leads: ${leads.length} (${Object.keys(LEAD_COUNTS).map((k) => `${k} ${leads.filter((l) => l.kind === k).length}`).join(', ')})`);
}

// ---------- step: sources ----------

async function fetchAndStore(sp: string, entry: Omit<SourceEntry, 'state'>): Promise<SourceEntry> {
  const fetched = await fetchFromNcbi(entry.record);
  if (!fetched) {
    log(sp, { step: 'sources', pmid: entry.pmid, result: 'no usable text' });
    return { ...entry, state: 'no-text' };
  }
  const cut = fetched.text.length > MAX_TEXT;
  const text = cut ? fetched.text.slice(0, MAX_TEXT) : fetched.text;
  fs.mkdirSync(dir(sp, 'text'), { recursive: true });
  fs.writeFileSync(textFile(sp, entry.pmid, 1), text);
  if (cut) log(sp, { step: 'sources', pmid: entry.pmid, result: `text cut at ${MAX_TEXT} of ${fetched.text.length} characters` });
  return {
    ...entry,
    state: 'fetched',
    textKind: fetched.textKind,
    licence: fetched.licence,
    fetchedFrom: fetched.from,
    fetchedAt: now(),
    textChars: text.length,
    ...(cut ? { cutAt: MAX_TEXT } : {}),
  };
}

async function stepSources(sp: string) {
  let leads = readJson<Lead[]>(dir(sp, 'leads.json'), []);
  if (MAX_LEADS) leads = leads.slice(0, MAX_LEADS);
  const sources = readJson<SourceEntry[]>(sourcesFile(sp), []);
  const doneLeads = new Set(sources.filter((s) => !s.replaces).map((s) => s.lead.query));
  const taken = new Set(sources.map((s) => s.pmid));
  const misses = readJson<string[]>(dir(sp, 'leads-without-source.json'), []);
  for (const lead of leads) {
    if (doneLeads.has(lead.query) || misses.includes(lead.query)) continue;
    const chosen: SourceEntry[] = [];
    try {
      // The twelve best-ranked candidates; a model then picks the one that is on the subject and most
      // authoritative, plus a full-text companion when that one can only be read as an abstract.
      const candidates = (await candidatesForLead(lead.query)).filter((c) => !taken.has(c.pmid)).slice(0, 12);
      if (candidates.length) {
        const pick = await claudeJson(sp, 'sources-select', MODELS.kbScout, SELECT_SYSTEM, selectPrompt(lead, candidates), 600);
        const byId = (v: unknown) => candidates.find((c) => c.pmid === String(v || '').replace(/\D/g, ''));
        const primary = byId(pick.primary);
        const companion = byId(pick.fullText);
        for (const c of [primary, companion]) {
          if (!c || chosen.some((x) => x.pmid === c.pmid)) continue;
          // The companion is only read when the primary could not be read in full.
          if (c === companion && chosen.some((x) => x.textKind === 'full-text')) continue;
          const { score: _score, ...record } = c;
          const entry = await fetchAndStore(sp, { pmid: c.pmid, lead, record });
          if (entry.state === 'fetched') chosen.push(entry);
        }
        log(sp, { step: 'sources', lead: lead.query, primary: primary?.pmid, fullText: companion?.pmid, reason: String(pick.reason || '').slice(0, 200) });
      }
    } catch (err: any) {
      log(sp, { step: 'sources', lead: lead.query, error: String(err?.message || err).slice(0, 200) });
      continue; // left for the next run
    }
    if (chosen.length) {
      for (const c of chosen) {
        sources.push(c);
        taken.add(c.pmid);
      }
      writeJson(sourcesFile(sp), sources);
    } else {
      misses.push(lead.query);
      writeJson(dir(sp, 'leads-without-source.json'), misses);
      log(sp, { step: 'sources', lead: lead.query, result: 'no source found' });
    }
  }
  // Replacement sources queued by a reviewer: fetch their text.
  for (const s of sources) {
    if (s.state === 'fetched' || s.state === 'no-text') continue;
    Object.assign(s, await fetchAndStore(sp, { pmid: s.pmid, lead: s.lead, record: s.record, replaces: s.replaces }));
    writeJson(sourcesFile(sp), sources);
  }
  const fetched = sources.filter((s) => s.state === 'fetched');
  console.log(`[${sp}] sources: ${fetched.length} with text (${fetched.filter((s) => s.textKind === 'full-text').length} full text, ${fetched.filter((s) => s.textKind === 'abstract').length} abstract only); ${misses.length} leads without a source`);
}

// ---------- step: extract ----------

function toKnowledgeSource(s: SourceEntry, issuingBody: string): KnowledgeSource {
  return {
    id: `pmid:${s.pmid}`,
    pmid: s.pmid,
    ...(s.record.pmcid ? { pmcid: s.record.pmcid } : {}),
    ...(s.record.doi ? { doi: s.record.doi } : {}),
    title: s.record.title,
    journal: s.record.journal,
    year: s.record.year,
    pubTypes: s.record.pubTypes,
    tier: s.record.tier,
    ...(issuingBody ? { issuingBody } : {}),
    url: `https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/`,
    licence: s.licence || 'not stated',
    textKind: s.textKind || 'abstract',
    fetchedAt: s.fetchedAt || now(),
  };
}

async function stepExtract(sp: string) {
  const sources = readJson<SourceEntry[]>(sourcesFile(sp), []).filter((s) => s.state === 'fetched' && !fs.existsSync(itemsFile(sp, s.pmid)));
  const title = SPECIALTY_REFERENCES[sp as keyof typeof SPECIALTY_REFERENCES].title;
  let done = 0;
  await pool(sources, CONCURRENCY, async (s) => {
    try {
      const text = fs.readFileSync(textFile(sp, s.pmid, 1), 'utf8');
      const out = await claudeJson(sp, 'extract', MODELS.kbExtractor, EXTRACT_SYSTEM, extractPrompt(title, s.lead, { title: s.record.title, journal: s.record.journal, year: s.record.year, textKind: s.textKind! }, text), 16000);
      const srcTokens = tokens(text);
      let n = 0;
      const items: WorkItem[] = (Array.isArray(out.items) ? out.items : [])
        .filter((it: any) => it && ITEM_TYPES.includes(it.type) && typeof it.title === 'string' && Array.isArray(it.statements))
        .map((it: any) => {
          const statements: WorkStatement[] = it.statements
            .filter((st: any) => st && typeof st.text === 'string' && typeof st.quote === 'string')
            .map((st: any) => ({ n: ++n, role: STATEMENT_ROLES.includes(st.role) ? st.role : 'general', text: st.text.trim(), quote: st.quote.trim() }));
          const { removed } = codeCheckStatements(statements, text);
          for (const r of removed) r.statement.code = r.reason;
          return {
            type: it.type,
            title: it.title.trim().slice(0, 200),
            appliesTo: (Array.isArray(it.appliesTo) ? it.appliesTo : []).map((a: any) => String(a).trim()).filter((a: string) => a.length >= 2).slice(0, 12),
            statements,
          };
        });
      // The issuing body must be named in the text, or it is not recorded.
      const named = typeof out.issuingBody === 'string' ? out.issuingBody.trim() : '';
      const bodyInText = named && containsRun(srcTokens, tokens(named)) ? named.slice(0, 160) : '';
      const file: WorkFile = {
        pmid: s.pmid,
        lead: s.lead,
        source: toKnowledgeSource(s, bodyInText),
        stage: 'extracted',
        extraction: { model: MODELS.kbExtractor, at: now(), relevant: out.relevant !== false && items.length > 0, issuingBody: bodyInText },
        items,
      };
      writeJson(itemsFile(sp, s.pmid), file);
      const all = items.flatMap((i) => i.statements);
      log(sp, { step: 'extract', pmid: s.pmid, relevant: file.extraction.relevant, items: items.length, statements: all.length, removedByCode: all.filter((x) => x.code).length });
    } catch (err: any) {
      log(sp, { step: 'extract', pmid: s.pmid, error: String(err?.message || err).slice(0, 300) });
    }
    done++;
    if (done % 10 === 0) console.log(`[${sp}] extract: ${done}/${sources.length}`);
  });
  console.log(`[${sp}] extract: ${done} source(s) processed`);
}

/** True when `run` occurs in `src` as a contiguous run of tokens. */
function containsRun(src: string[], run: string[]): boolean {
  if (run.length === 0) return false;
  for (let i = 0; i <= src.length - run.length; i++) {
    let j = 0;
    while (j < run.length && src[i + j] === run[j]) j++;
    if (j === run.length) return true;
  }
  return false;
}

// ---------- reviewing (used by both passes) ----------

const allFiles = (sp: string): WorkFile[] =>
  fs.existsSync(dir(sp, 'items'))
    ? fs.readdirSync(dir(sp, 'items')).filter((f) => f.endsWith('.json')).map((f) => readJson<WorkFile>(dir(sp, 'items', f), null as any))
    : [];

function reviewable(file: WorkFile, pass: 1 | 2): ReviewableItem[] {
  return file.items
    .map((it) => ({
      title: it.title,
      type: it.type,
      statements: it.statements.filter((s) => !s.code && !(pass === 2 && s.code2)).map((s) => ({ n: s.n, text: s.text, quote: s.quote })),
    }))
    .filter((it) => it.statements.length > 0);
}

async function review(sp: string, pass: 1 | 2, file: WorkFile, text: string): Promise<{ bodyOk: boolean; supported: number; total: number }> {
  const items = reviewable(file, pass);
  const total = items.reduce((n, it) => n + it.statements.length, 0);
  if (total === 0) return { bodyOk: true, supported: 0, total: 0 };
  const prompt = reviewPrompt({ title: file.source.title, journal: file.source.journal, year: file.source.year, issuingBody: file.extraction.issuingBody }, items, text);
  const out =
    pass === 1
      ? await claudeJson(sp, 'confirm', MODELS.kbReviewer, REVIEW_SYSTEM, prompt, 12000, REVIEW_EFFORT)
      : await openaiJson(sp, 'doublecheck', MODELS.kbSecondReviewer, REVIEW_SYSTEM, prompt, 30000);
  const verdicts = new Map<number, { verdict: string; reason?: string }>();
  for (const v of Array.isArray(out.statements) ? out.statements : []) {
    if (typeof v?.n === 'number' && typeof v?.verdict === 'string') verdicts.set(v.n, { verdict: v.verdict, ...(v.reason ? { reason: String(v.reason).slice(0, 300) } : {}) });
  }
  const titles = new Map<number, { ok: boolean; reason?: string }>();
  for (const t of Array.isArray(out.items) ? out.items : []) {
    if (typeof t?.i === 'number') titles.set(t.i, { ok: t.titleAccurate !== false, ...(t.reason ? { reason: String(t.reason).slice(0, 300) } : {}) });
  }
  let supported = 0;
  let listed = 0;
  for (const it of file.items) {
    const shown = it.statements.filter((s) => !s.code && !(pass === 2 && s.code2));
    if (shown.length === 0) continue;
    listed++;
    // A statement the reviewer did not return a verdict for is not confirmed.
    for (const s of shown) {
      const v = verdicts.get(s.n) || { verdict: 'no-verdict', reason: 'the reviewer returned no verdict' };
      if (pass === 1) s.p1 = v;
      else s.p2 = v;
      if (v.verdict === 'supported') supported++;
    }
    const t = titles.get(listed) || { ok: false, reason: 'the reviewer returned no verdict on the title' };
    if (pass === 1) it.p1Title = t;
    else it.p2Title = t;
  }
  return { bodyOk: out.issuingBodyNamedInText !== false, supported, total };
}

/** Is a guideline-tier source replaced by a later one? Other tiers are only checked for retraction. */
async function replacement(sp: string, pass: 1 | 2, file: WorkFile): Promise<{ replacedBy?: string; note?: string }> {
  if (file.source.tier !== 'guideline') return {};
  const candidates = await possibleReplacements({ pmid: file.pmid, title: file.source.title, year: file.source.year }, pass === 1 ? 'pubmed' : 'europepmc');
  if (candidates.length === 0) return {};
  const prompt = currencyPrompt(file.source, candidates);
  const out =
    pass === 1
      ? await claudeJson(sp, 'confirm-currency', MODELS.kbReviewer, CURRENCY_SYSTEM, prompt, 600)
      : await openaiJson(sp, 'doublecheck-currency', MODELS.kbSecondReviewer, CURRENCY_SYSTEM, prompt, 4000);
  const by = out.replacedBy ? String(out.replacedBy).replace(/\D/g, '') : '';
  if (by && candidates.some((c) => c.pmid === by)) return { replacedBy: by, note: `replaced by PMID ${by}: ${String(out.reason || '').slice(0, 240)}` };
  return {};
}

// ---------- step: confirm (pass 1) ----------

async function stepConfirm(sp: string): Promise<number> {
  const files = allFiles(sp).filter((f) => f.stage === 'extracted');
  const sources = readJson<SourceEntry[]>(sourcesFile(sp), []);
  let queued = 0;
  let done = 0;
  await pool(files, CONCURRENCY, async (file) => {
    try {
      const text = fs.readFileSync(textFile(sp, file.pmid, 1), 'utf8');
      // Gate 1: the identifier resolves and the record is not retracted. Gate 3: not replaced.
      const { corrections } = await pubmedAbstract(file.pmid);
      const retracted = corrections.filter((c) => /retract|expression of concern/i.test(c.type));
      const updates = corrections.filter((c) => /^UpdateIn$|^RepublishedIn$/i.test(c.type));
      let replacedBy = updates.find((u) => u.pmid)?.pmid;
      let note = retracted.length ? `PubMed records: ${retracted.map((c) => c.type).join(', ')}` : replacedBy ? `PubMed records an update: PMID ${replacedBy}` : undefined;
      const r = file.extraction.relevant ? await review(sp, 1, file, text) : { bodyOk: true, supported: 0, total: 0 };
      if (!r.bodyOk) {
        file.source.issuingBody = undefined;
        file.extraction.issuingBody = '';
      }
      if (!retracted.length && !replacedBy && file.extraction.relevant) {
        const rep = await replacement(sp, 1, file);
        if (rep.replacedBy) {
          replacedBy = rep.replacedBy;
          note = rep.note;
        }
      }
      file.pass1 = {
        pass: 1,
        at: now(),
        reviewer: MODELS.kbReviewer,
        fetchedFrom: sources.find((s) => s.pmid === file.pmid)?.fetchedFrom || 'NCBI',
        sourceIsReal: retracted.length === 0,
        sourceIsCurrent: !replacedBy,
        ...(note ? { note } : {}),
        statementsIn: r.total,
        statementsSupported: r.supported,
        ...(replacedBy ? { replacedBy } : {}),
        corrections: corrections.map((c) => c.type),
      };
      file.stage = 'pass1';
      writeJson(itemsFile(sp, file.pmid), file);
      log(sp, { step: 'confirm', pmid: file.pmid, real: file.pass1.sourceIsReal, current: file.pass1.sourceIsCurrent, note, statements: r.total, supported: r.supported });
      // Use the newer source: queue it for the same lead.
      if (replacedBy && !sources.some((s) => s.pmid === replacedBy)) {
        const rec = (await pubmedRecords([replacedBy])).get(replacedBy);
        if (rec) {
          sources.push({ pmid: replacedBy, lead: file.lead, record: rec, replaces: file.pmid, state: 'queued' });
          writeJson(sourcesFile(sp), sources);
          queued++;
        }
      }
    } catch (err: any) {
      log(sp, { step: 'confirm', pmid: file.pmid, error: String(err?.message || err).slice(0, 300) });
    }
    done++;
    if (done % 10 === 0) console.log(`[${sp}] confirm: ${done}/${files.length}`);
  });
  console.log(`[${sp}] confirm: ${done} source(s) reviewed, ${queued} replacement source(s) queued`);
  return queued;
}

// ---------- step: doublecheck (pass 2) ----------

function finalise(sp: string, file: WorkFile): KnowledgeItem[] {
  const p1 = file.pass1!;
  const p2 = file.pass2!;
  const sourceOk = p1.sourceIsReal && p2.sourceIsReal && p1.sourceIsCurrent && p2.sourceIsCurrent;
  const out: KnowledgeItem[] = [];
  file.items.forEach((it, i) => {
    const both = it.statements.filter((s) => !s.code && !s.code2 && s.p1?.verdict === 'supported' && s.p2?.verdict === 'supported');
    // Disagreements are not resolved in favour of either reviewer. The repair step rewrites a disputed
    // statement once and both reviewers read it again; one still in dispute is left out, and logged.
    for (const s of it.statements) {
      if (s.code || s.code2) continue;
      const a = s.p1?.verdict;
      const b = s.p2?.verdict;
      if (a && b && (a === 'supported') !== (b === 'supported')) log(sp, { step: file.repair ? 'disagreement-after-repair' : 'disagreement', pmid: file.pmid, statement: s.n, pass1: s.p1, pass2: s.p2 });
    }
    const titleOk = it.p1Title?.ok === true && it.p2Title?.ok === true;
    const status: KnowledgeItem['status'] = !sourceOk ? (p1.sourceIsReal && p2.sourceIsReal ? 'held' : 'rejected') : both.length === 0 || !titleOk || it.appliesTo.length === 0 ? 'rejected' : 'confirmed-twice';
    const item: KnowledgeItem = {
      id: `${sp}-${file.pmid}-${i + 1}`,
      specialty: sp,
      type: it.type as KnowledgeItem['type'],
      title: it.title,
      appliesTo: it.appliesTo.length ? it.appliesTo : [file.lead.topic],
      statements: (status === 'confirmed-twice' ? both : it.statements.filter((s) => !s.code)).slice(0, 40).map((s) => ({ role: s.role as any, text: s.text, quote: s.quote })),
      source: file.source,
      madeBy: { model: file.extraction.model, at: file.extraction.at, lead: `${file.lead.kind}: ${file.lead.topic}` },
      status,
      confirmations: [bare(p1), bare(p2)],
    };
    if (item.statements.length === 0) return;
    // What the source gave that is not published: said on the item, so it is not read as the full set.
    if (status === 'confirmed-twice') {
      const kept = new Set(both.slice(0, 40));
      const left = it.statements.filter((s) => !kept.has(s));
      if (left.length) {
        const byRole: Record<string, number> = {};
        for (const s of left) byRole[s.role] = (byRole[s.role] || 0) + 1;
        item.omitted = { total: left.length, byRole };
      }
    }
    const parsed = KnowledgeItemSchema.safeParse(item);
    if (!parsed.success) {
      log(sp, { step: 'finalise', pmid: file.pmid, item: item.id, error: parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ').slice(0, 300) });
      return;
    }
    out.push(parsed.data as KnowledgeItem);
  });
  return out;
}
const bare = (c: Confirmation & { replacedBy?: string; corrections?: string[] }): Confirmation => {
  const { replacedBy: _r, corrections: _c, ...rest } = c;
  return rest;
};

async function stepDoubleCheck(sp: string) {
  // Only sources whose first pass found something to confirm go to the second.
  const files = allFiles(sp).filter((f) => f.stage === 'pass1');
  let done = 0;
  await pool(files, CONCURRENCY, async (file) => {
    try {
      const p1 = file.pass1!;
      const worth = file.extraction.relevant && p1.sourceIsReal && p1.statementsSupported > 0;
      // Gate 1 again, from a different index: Europe PMC holds the record, with the same title and year.
      const epmc = await europePmcRecord(file.pmid);
      const real = !!epmc && !epmc.retracted && sameTitle(epmc.title, file.source.title) && Math.abs(epmc.year - file.source.year) <= 1;
      let note = !epmc ? 'Europe PMC has no record for this PubMed id' : epmc.retracted ? 'Europe PMC marks the record as retracted' : !real ? `Europe PMC record differs: "${epmc.title.slice(0, 80)}" (${epmc.year})` : undefined;
      let r = { bodyOk: true, supported: 0, total: 0 };
      let from = 'not fetched';
      let replacedBy: string | undefined;
      if (worth && real) {
        const fetched = await fetchIndependently({ pmid: file.pmid, pmcid: file.source.pmcid, title: file.source.title }, file.source.textKind, epmc);
        if (!fetched) {
          note = 'the text could not be fetched a second time';
        } else {
          from = fetched.from;
          const text = fetched.text.slice(0, MAX_TEXT);
          fs.mkdirSync(dir(sp, 'text2'), { recursive: true });
          fs.writeFileSync(textFile(sp, file.pmid, 2), text);
          // The code check again, against the second copy of the text.
          for (const it of file.items) {
            const live = it.statements.filter((s) => !s.code);
            for (const x of codeCheckStatements(live, text).removed) x.statement.code2 = x.reason;
          }
          r = await review(sp, 2, file, text);
          // The issuing body is recorded only if both reviewers found it named in the text.
          if (!r.bodyOk) {
            file.source.issuingBody = undefined;
            file.extraction.issuingBody = '';
          }
          const rep = await replacement(sp, 2, file);
          if (rep.replacedBy) {
            replacedBy = rep.replacedBy;
            note = rep.note;
          }
        }
      }
      file.pass2 = {
        pass: 2,
        at: now(),
        reviewer: MODELS.kbSecondReviewer,
        fetchedFrom: from,
        sourceIsReal: real,
        sourceIsCurrent: !replacedBy,
        ...(note ? { note } : {}),
        statementsIn: r.total,
        statementsSupported: r.supported,
        ...(replacedBy ? { replacedBy } : {}),
      };
      file.stage = 'pass2';
      file.final = finalise(sp, file);
      writeJson(itemsFile(sp, file.pmid), file);
      log(sp, { step: 'doublecheck', pmid: file.pmid, real: file.pass2.sourceIsReal, current: file.pass2.sourceIsCurrent, note, statements: r.total, supported: r.supported, published: file.final.filter(isPublishable).length });
    } catch (err: any) {
      log(sp, { step: 'doublecheck', pmid: file.pmid, error: String(err?.message || err).slice(0, 300) });
    }
    done++;
    if (done % 10 === 0) console.log(`[${sp}] doublecheck: ${done}/${files.length}`);
  });
  console.log(`[${sp}] doublecheck: ${done} source(s) reviewed`);
}

// ---------- step: repair (rewrite what a reviewer rejected, then both reviewers again) ----------

/**
 * Both reviewers read a chosen set of statements (and their items' titles) against the source.
 * `entries[k].index` is the item's position in file.items.
 */
async function reviewEntries(
  sp: string,
  pass: 1 | 2,
  file: WorkFile,
  text: string,
  entries: Array<{ index: number; item: ReviewableItem }>,
): Promise<{ verdicts: Map<number, { verdict: string; reason?: string }>; titles: Map<number, { ok: boolean; reason?: string }> }> {
  const prompt = reviewPrompt({ title: file.source.title, journal: file.source.journal, year: file.source.year, issuingBody: file.extraction.issuingBody }, entries.map((e) => e.item), text);
  const out =
    pass === 1
      ? await claudeJson(sp, 'repair-confirm', MODELS.kbReviewer, REVIEW_SYSTEM, prompt, 12000, REVIEW_EFFORT)
      : await openaiJson(sp, 'repair-doublecheck', MODELS.kbSecondReviewer, REVIEW_SYSTEM, prompt, 30000);
  const verdicts = new Map<number, { verdict: string; reason?: string }>();
  for (const v of Array.isArray(out.statements) ? out.statements : []) {
    if (typeof v?.n === 'number' && typeof v?.verdict === 'string') verdicts.set(v.n, { verdict: v.verdict, ...(v.reason ? { reason: String(v.reason).slice(0, 300) } : {}) });
  }
  const titles = new Map<number, { ok: boolean; reason?: string }>();
  for (const t of Array.isArray(out.items) ? out.items : []) {
    const e = typeof t?.i === 'number' ? entries[t.i - 1] : undefined;
    if (e) titles.set(e.index, { ok: t.titleAccurate !== false, ...(t.reason ? { reason: String(t.reason).slice(0, 300) } : {}) });
  }
  return { verdicts, titles };
}

const supportedTwice = (s: WorkStatement) => !s.code && !s.code2 && s.p1?.verdict === 'supported' && s.p2?.verdict === 'supported';

async function stepRepair(sp: string) {
  const files = allFiles(sp).filter((f) => f.stage === 'pass2' && f.pass1 && f.pass2 && !f.repair);
  // --max-sources N: stop after N sources that need a model call (for a trial run).
  let callsLeft = flag('max-sources') ? Number(flag('max-sources')) : Infinity;
  let done = 0;
  await pool(files, CONCURRENCY, async (file) => {
    try {
      const p1 = file.pass1!;
      const p2 = file.pass2!;
      const at = now();
      const sourceOk = p1.sourceIsReal && p2.sourceIsReal && p1.sourceIsCurrent && p2.sourceIsCurrent;
      const haveText = fs.existsSync(textFile(sp, file.pmid, 1)) && fs.existsSync(textFile(sp, file.pmid, 2));
      // A statement is in dispute when both reviewers ruled on it and at least one did not call it supported.
      const targets = file.items
        .map((it, index) => {
          const ruled = it.statements.filter((s) => !s.code && !s.code2 && s.p1 && s.p2);
          return { it, index, rejected: ruled.filter((s) => !supportedTwice(s)), badTitle: ruled.length > 0 && !(it.p1Title?.ok === true && it.p2Title?.ok === true) };
        })
        .filter((t) => t.rejected.length > 0 || t.badTitle);
      const counts = { statementsTried: 0, statementsRewritten: 0, statementsConfirmed: 0, titlesTried: 0, titlesConfirmed: 0 };
      if (sourceOk && haveText && targets.length > 0 && callsLeft-- <= 0) return;
      if (sourceOk && haveText && targets.length > 0) {
        const text1 = fs.readFileSync(textFile(sp, file.pmid, 1), 'utf8');
        const text2 = fs.readFileSync(textFile(sp, file.pmid, 2), 'utf8');
        const entries: RepairEntry[] = targets.map((t) => ({
          i: t.index + 1,
          type: t.it.type,
          title: t.it.title,
          titleObjections: t.badTitle ? [t.it.p1Title, t.it.p2Title].filter((x) => x && x.ok !== true).map((x) => x!.reason || 'title called inaccurate') : [],
          kept: t.it.statements.filter(supportedTwice).map((s) => s.text),
          rejected: t.rejected.map((s) => ({
            n: s.n,
            role: s.role,
            text: s.text,
            quote: s.quote,
            objections: [s.p1, s.p2].filter((v) => v && v.verdict !== 'supported').map((v) => `${v!.verdict}: ${v!.reason || 'no reason given'}`),
          })),
        }));
        counts.statementsTried = targets.reduce((n, t) => n + t.rejected.length, 0);
        counts.titlesTried = targets.filter((t) => t.badTitle).length;
        const out = await claudeJson(sp, 'repair', MODELS.kbExtractor, REPAIR_SYSTEM, repairPrompt({ title: file.source.title, journal: file.source.journal, year: file.source.year }, entries, text1), 16000, 'high');
        const answers = new Map<number, any>((Array.isArray(out.statements) ? out.statements : []).filter((a: any) => typeof a?.n === 'number').map((a: any) => [a.n, a]));
        const newTitles = new Map<number, string>((Array.isArray(out.titles) ? out.titles : []).filter((a: any) => typeof a?.i === 'number' && typeof a?.title === 'string').map((a: any) => [a.i, a.title.trim()]));
        const tok1 = tokens(text1);
        const tok2 = tokens(text2);
        const rewritten = new Set<WorkStatement>();
        const retitled = new Set<WorkItem>();
        for (const t of targets) {
          for (const s of t.rejected) {
            const a = answers.get(s.n);
            if (!a || a.action !== 'rewrite' || typeof a.text !== 'string' || typeof a.quote !== 'string') {
              s.repair = { at, outcome: a?.action === 'drop' ? 'dropped' : 'no-answer' };
              continue;
            }
            const cand = { text: a.text.trim(), quote: a.quote.trim() };
            // The same code check as extraction, against both copies of the text, and the lengths the schema allows.
            const problem =
              cand.text.length > 700 || cand.quote.length > 900 || cand.quote.length < 15
                ? 'statement or passage outside the allowed length'
                : statementProblem(cand, tok1) || statementProblem(cand, tok2);
            if (problem) {
              s.repair = { at, outcome: 'failed-code', reason: problem };
              continue;
            }
            s.repair = { at, outcome: 'rewritten', original: { text: s.text, quote: s.quote, p1: s.p1, p2: s.p2 } };
            s.text = cand.text;
            s.quote = cand.quote;
            // Verdicts on the old wording do not carry over.
            s.p1 = { verdict: 'no-verdict', reason: 'rewritten; not yet reviewed' };
            s.p2 = { verdict: 'no-verdict', reason: 'rewritten; not yet reviewed' };
            rewritten.add(s);
          }
          const title = newTitles.get(t.index + 1);
          if (t.badTitle && title && title.length >= 8 && title.length <= 200 && title !== t.it.title) {
            t.it.titleRepair = { at, original: t.it.title, p1Title: t.it.p1Title, p2Title: t.it.p2Title };
            t.it.title = title;
            t.it.p1Title = { ok: false, reason: 'rewritten; not yet reviewed' };
            t.it.p2Title = { ok: false, reason: 'rewritten; not yet reviewed' };
            retitled.add(t.it);
          }
        }
        counts.statementsRewritten = rewritten.size;
        // Both reviewers again. A retitled item is shown with every statement it would publish, so the
        // title can be judged; statements already confirmed twice keep the verdicts they have.
        const toReview = targets
          .map((t) => {
            const shown = t.it.statements.filter((s) => rewritten.has(s) || (retitled.has(t.it) && supportedTwice(s)));
            return { index: t.index, it: t.it, item: { title: t.it.title, type: t.it.type, statements: shown.map((s) => ({ n: s.n, text: s.text, quote: s.quote })) } };
          })
          .filter((e) => e.item.statements.length > 0);
        if (toReview.length > 0) {
          const [r1, r2] = await Promise.all([reviewEntries(sp, 1, file, text1, toReview), reviewEntries(sp, 2, file, text2, toReview)]);
          const none = { verdict: 'no-verdict', reason: 'the reviewer returned no verdict' };
          for (const e of toReview) {
            for (const s of e.it.statements) {
              if (!rewritten.has(s)) continue;
              s.p1 = r1.verdicts.get(s.n) || none;
              s.p2 = r2.verdicts.get(s.n) || none;
              if (supportedTwice(s)) counts.statementsConfirmed++;
            }
            if (retitled.has(e.it)) {
              e.it.p1Title = r1.titles.get(e.index) || { ok: false, reason: 'the reviewer returned no verdict on the title' };
              e.it.p2Title = r2.titles.get(e.index) || { ok: false, reason: 'the reviewer returned no verdict on the title' };
              if (e.it.p1Title.ok && e.it.p2Title.ok) counts.titlesConfirmed++;
            }
          }
        }
      }
      file.repair = { at, model: MODELS.kbExtractor, ...counts };
      file.final = finalise(sp, file);
      writeJson(itemsFile(sp, file.pmid), file);
      log(sp, { step: 'repair', pmid: file.pmid, ...counts, published: file.final.filter(isPublishable).length });
    } catch (err: any) {
      log(sp, { step: 'repair', pmid: file.pmid, error: String(err?.message || err).slice(0, 300) });
    }
    done++;
    if (done % 10 === 0) console.log(`[${sp}] repair: ${done}/${files.length}`);
  });
  const left = allFiles(sp).filter((f) => f.stage === 'pass2' && !f.repair).length;
  console.log(`[${sp}] repair: ${done} source(s) handled${left ? `; NOT FINISHED: ${left} left, run the step again` : ''}`);
}

// ---------- step: publish ----------

async function vector(pathname: string, body: unknown): Promise<any> {
  const url = process.env.UPSTASH_VECTOR_REST_URL;
  const token = process.env.UPSTASH_VECTOR_REST_TOKEN;
  if (!url || !token) throw new Error('UPSTASH_VECTOR_REST_URL / UPSTASH_VECTOR_REST_TOKEN not set');
  const res = await fetchWithResilience(`${url}/${pathname}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { timeoutMs: 60_000, maxRetries: 3, label: 'upstash-vector' });
  if (!res.ok) throw new Error(`vector index ${pathname}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function stepPublish(sp: string) {
  const ns = namespaceFor(sp);
  // Never write outside a specialty namespace: the default namespace is the live disease index.
  if (!/^skb-[a-z-]+$/.test(ns)) throw new Error(`refusing to write to namespace "${ns}"`);
  const files = allFiles(sp).filter((f) => f.stage === 'pass2');
  const everything = files.flatMap((f) => f.final || []);
  // The build refuses anything that is not confirmed twice.
  const items = everything.filter(isPublishable);
  const published = items.map(toPublished);
  if (published.length) {
    const vectors = await generateEmbeddings(items.map((it) => `${it.title}\n${it.appliesTo.join('; ')}\n${it.statements.map((s) => s.text).join(' ')}`.slice(0, 7000)));
    for (let i = 0; i < published.length; i += 100) {
      await vector(`upsert/${ns}`, published.slice(i, i + 100).map((p, k) => ({ id: p.id, vector: vectors[i + k], metadata: p })));
    }
  }
  // Remove items published by an earlier run that are no longer confirmed (by id, never by clearing the namespace).
  const manifestFile = dir(sp, 'published-ids.json');
  const before = readJson<string[]>(manifestFile, []);
  const ids = new Set(published.map((p) => p.id));
  const stale = before.filter((id) => !ids.has(id));
  if (stale.length) await vector(`delete/${ns}`, stale);
  writeJson(manifestFile, [...ids]);
  writeJson(dir(sp, 'published.json'), published);
  writeSummary(sp, files);
  console.log(`[${sp}] publish: ${published.length} item(s), ${items.reduce((n, it) => n + it.statements.length, 0)} statement(s) in ${ns}; ${stale.length} stale item(s) removed`);
}

// ---------- summary page and source list (committed; no copied text) ----------

function costOf(sp: string): { dollars: number; byStep: Record<string, number> } {
  const file = dir(sp, 'cost.jsonl');
  const byStep: Record<string, number> = {};
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
      const c = JSON.parse(line);
      byStep[c.step] = (byStep[c.step] || 0) + c.dollars;
    }
  }
  return { dollars: Object.values(byStep).reduce((a, b) => a + b, 0), byStep };
}

function writeSummary(sp: string, files: WorkFile[]) {
  const ref = SPECIALTY_REFERENCES[sp as keyof typeof SPECIALTY_REFERENCES];
  const sources = readJson<SourceEntry[]>(sourcesFile(sp), []);
  const rows = files
    .map((f) => {
      const final = f.final || [];
      const pub = final.filter(isPublishable);
      const extracted = f.items.flatMap((i) => i.statements);
      const outcome = pub.length
        ? 'published'
        : !f.extraction.relevant
          ? 'not used: no diagnostic content on the subject'
          : final.some((i) => i.status === 'held')
            ? `held: ${f.pass1?.note || f.pass2?.note || 'replaced by a newer source'}`
            : !(f.pass1?.sourceIsReal && f.pass2?.sourceIsReal)
              ? `rejected: ${f.pass1?.note || f.pass2?.note || 'source not confirmed'}`
              : 'not used: no statement confirmed by both passes';
      return {
        pmid: f.pmid,
        title: f.source.title,
        journal: f.source.journal,
        year: f.source.year,
        issuingBody: f.source.issuingBody || '',
        tier: f.source.tier,
        textKind: f.source.textKind,
        licence: f.source.licence,
        url: f.source.url,
        lead: `${f.lead.kind}: ${f.lead.topic}`,
        secondFetch: f.pass2?.fetchedFrom || '',
        statementsExtracted: extracted.length,
        removedByCode: extracted.filter((s) => s.code || s.code2).length,
        pass1Supported: extracted.filter((s) => s.p1?.verdict === 'supported').length,
        pass2Supported: extracted.filter((s) => s.p2?.verdict === 'supported').length,
        itemsPublished: pub.length,
        statementsPublished: pub.reduce((n, i) => n + i.statements.length, 0),
        types: [...new Set(pub.map((i) => i.type))],
        outcome,
      };
    })
    .sort((a, b) => b.itemsPublished - a.itemsPublished || a.title.localeCompare(b.title));
  writeJson(path.join(DOCS, 'sources', `${sp}.json`), { specialty: sp, builtAt: now(), sources: rows });

  const pub = rows.filter((r) => r.itemsPublished > 0);
  const items = files.flatMap((f) => (f.final || []).filter(isPublishable));
  const byType = ITEM_TYPES.map((t) => `${ITEM_TYPE_LABEL[t]}: ${items.filter((i) => i.type === t).length}`).join(' · ');
  const cell = (s: string) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ');
  const cost = costOf(sp);
  const md = `# ${ref.title}: knowledge base sources

Built ${now().slice(0, 10)} by \`scripts/specialty-kb/build.ts\`. This page is a record, not an approval step. No clinician has reviewed it.

- **Published items:** ${items.length} (${byType}), holding ${items.reduce((n, i) => n + i.statements.length, 0)} statements
- **Sources published from:** ${pub.length} of ${rows.length} read (${pub.filter((r) => r.textKind === 'full-text').length} read in full text, ${pub.filter((r) => r.textKind === 'abstract').length} from the abstract only)
- **Sources found but with no fetchable text:** ${sources.filter((s) => s.state === 'no-text').length}
- **Statements:** ${rows.reduce((n, r) => n + r.statementsExtracted, 0)} extracted; ${rows.reduce((n, r) => n + r.removedByCode, 0)} removed by the code check; ${rows.reduce((n, r) => n + r.statementsPublished, 0)} confirmed by both passes and published
- **Model cost of this build:** $${cost.dollars.toFixed(2)} (estimate from token counts)

How every item was confirmed: the supporting passage of each statement was found word for word in the fetched text and its numbers were found in that passage (code); Claude read each statement against the source (pass 1); the record and text were fetched again, from Europe PMC where it serves them, and a model from another vendor read each statement without seeing pass 1 (pass 2). A statement is published only if both passes called it supported. One that either pass rejected was rewritten once from the source, using the objection, and both passes read it again; one still rejected is left out, and its item says that statements were left out. Guidelines were also checked for a newer version by both passes.

## Sources that items were published from

| Source | Issued by | Year | Kind | Read | Items | Statements | Link |
|---|---|---|---|---|---|---|---|
${pub.map((r) => `| ${cell(r.title)} (${cell(r.journal)}) | ${cell(r.issuingBody) || 'not named in the text'} | ${r.year} | ${r.tier} | ${r.textKind} | ${r.itemsPublished} | ${r.statementsPublished} | [PMID ${r.pmid}](${r.url}) |`).join('\n')}

## Sources read and not published

| Source | Year | Kind | Outcome | Link |
|---|---|---|---|---|
${rows.filter((r) => r.itemsPublished === 0).map((r) => `| ${cell(r.title)} (${cell(r.journal)}) | ${r.year} | ${r.tier} | ${cell(r.outcome)} | [PMID ${r.pmid}](${r.url}) |`).join('\n') || '| (none) | | | | |'}

## Licences recorded

The licence statement found with each text is recorded in \`docs/specialist-knowledge/sources/${sp}.json\`. Source text is kept out of this repository. Licences are reviewed before any wider use.
`;
  fs.mkdirSync(DOCS, { recursive: true });
  fs.writeFileSync(path.join(DOCS, `${sp}.md`), md);
}

// ---------- step: status ----------

function stepStatus(sp: string) {
  const leads = readJson<Lead[]>(dir(sp, 'leads.json'), []);
  const sources = readJson<SourceEntry[]>(sourcesFile(sp), []);
  const files = allFiles(sp);
  const final = files.flatMap((f) => f.final || []);
  const cost = costOf(sp);
  console.log(
    `[${sp}] leads ${leads.length} | sources ${sources.filter((s) => s.state === 'fetched').length} (full text ${sources.filter((s) => s.textKind === 'full-text').length}) | extracted ${files.length} | pass1 ${files.filter((f) => f.stage !== 'extracted').length} | pass2 ${files.filter((f) => f.stage === 'pass2').length} | items confirmed twice ${final.filter(isPublishable).length}, held ${final.filter((i) => i.status === 'held').length}, rejected ${final.filter((i) => i.status === 'rejected').length} | cost $${cost.dollars.toFixed(2)} ${JSON.stringify(Object.fromEntries(Object.entries(cost.byStep).map(([k, v]) => [k, Number(v.toFixed(2))])))}`,
  );
}

// ---------- step: record (one table across specialties, committed) ----------

function writeRecord() {
  const rows = SPECIALTIES.map((sp) => {
    const sources = readJson<SourceEntry[]>(sourcesFile(sp), []);
    const files = allFiles(sp);
    const final = files.flatMap((f) => f.final || []);
    const pub = final.filter(isPublishable);
    const st = files.flatMap((f) => f.items.flatMap((i) => i.statements));
    const from = files.filter((f) => (f.final || []).some(isPublishable));
    return {
      sp,
      leads: readJson<Lead[]>(dir(sp, 'leads.json'), []).length,
      read: files.length,
      fullText: files.filter((f) => f.source.textKind === 'full-text').length,
      publishedFrom: from.length,
      items: pub.length,
      byType: ITEM_TYPES.map((t) => pub.filter((i) => i.type === t).length),
      extracted: st.length,
      code: st.filter((x) => x.code || x.code2).length,
      p1: st.filter((x) => x.p1?.verdict === 'supported').length,
      p2: st.filter((x) => x.p2?.verdict === 'supported').length,
      statements: pub.reduce((n, i) => n + i.statements.length, 0),
      held: final.filter((i) => i.status === 'held').length,
      inDispute: st.filter((x) => x.repair).length,
      rewritten: st.filter((x) => x.repair?.outcome === 'rewritten').length,
      rewrittenConfirmed: st.filter((x) => x.repair?.outcome === 'rewritten' && supportedTwice(x)).length,
      retitled: files.flatMap((f) => f.items).filter((i) => i.titleRepair).length,
      retitledConfirmed: files.flatMap((f) => f.items).filter((i) => i.titleRepair && i.p1Title?.ok === true && i.p2Title?.ok === true).length,
      incomplete: pub.filter((i) => i.omitted).length,
      incompleteCore: pub.filter((i) => i.omitted && ['criterion', 'threshold', 'scoring', 'item'].some((r) => i.omitted!.byRole[r])).length,
      notRepaired: files.filter((f) => f.stage === 'pass2' && !f.repair).length,
      unfinished: files.filter((f) => f.stage !== 'pass2').length + sources.filter((x) => x.state === 'queued').length,
      cost: costOf(sp).dollars,
    };
  });
  type Row = (typeof rows)[number];
  const sum = (pick: (r: Row) => number) => rows.reduce((n, r) => n + pick(r), 0);
  const line = (r: Row) =>
    '| ' + [r.sp, r.leads, r.read, r.fullText, r.publishedFrom, r.items, r.byType.join(' / '), r.extracted, r.code, r.p1, r.p2, r.statements, r.held, r.unfinished, '$' + r.cost.toFixed(2)].join(' | ') + ' |';
  const total =
    '| ' +
    [
      '**All 14**',
      sum((r) => r.leads),
      sum((r) => r.read),
      sum((r) => r.fullText),
      sum((r) => r.publishedFrom),
      sum((r) => r.items),
      ITEM_TYPES.map((_, i) => sum((r) => r.byType[i])).join(' / '),
      sum((r) => r.extracted),
      sum((r) => r.code),
      sum((r) => r.p1),
      sum((r) => r.p2),
      sum((r) => r.statements),
      sum((r) => r.held),
      sum((r) => r.unfinished),
      '$' + sum((r) => r.cost).toFixed(2),
    ].join(' | ') +
    ' |';
  const md = [
    '# Specialty knowledge bases: build record',
    '',
    'Written ' + now().slice(0, 10) + ' by `node scripts/specialty-kb/run.cjs record`. Counts come from the working files; cost is an estimate from token counts and the price table in `scripts/specialty-kb/build.ts`.',
    '',
    '| Specialty | Leads | Sources read | Read in full text | Sources published from | Items | Criteria / pathway / questionnaire / test | Statements extracted | Removed by code | Supported, pass 1 | Supported, pass 2 | Statements published | Items held | Sources unfinished | Cost |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map(line),
    total,
    '',
    'A statement is published only when the code check passed on both fetches of the text and both reviewers called it supported, so "statements published" is smaller than either "supported" column. "Items held" are items whose source a reviewer found replaced by a newer one. The general internist has no knowledge base.',
    '',
    '## Repair pass',
    '',
    'A statement that either reviewer rejected was rewritten once from the source, using the objection, then put through the code check and both reviewers again; it is published only if both now call it supported. An item whose title a reviewer rejected was given a new title and checked the same way. The two "supported" columns above count verdicts after this pass. A published item that still lacks statements its source gave says so to the specialist ("Left out in review").',
    '',
    '| Specialty | Statements in dispute | Rewritten | Rewritten and confirmed by both | Titles rewritten | Titles confirmed by both | Published items marked incomplete | of which missing a criterion, threshold, item or scoring rule | Sources not yet repaired |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => '| ' + [r.sp, r.inDispute, r.rewritten, r.rewrittenConfirmed, r.retitled, r.retitledConfirmed, r.incomplete, r.incompleteCore, r.notRepaired].join(' | ') + ' |'),
    '| ' + ['**All 14**', sum((r) => r.inDispute), sum((r) => r.rewritten), sum((r) => r.rewrittenConfirmed), sum((r) => r.retitled), sum((r) => r.retitledConfirmed), sum((r) => r.incomplete), sum((r) => r.incompleteCore), sum((r) => r.notRepaired)].join(' | ') + ' |',
    '',
  ].join('\n');
  fs.mkdirSync(DOCS, { recursive: true });
  fs.writeFileSync(path.join(DOCS, 'build-record.md'), md);
  console.log('build record written: ' + sum((r) => r.items) + ' items, ' + sum((r) => r.statements) + ' statements, $' + sum((r) => r.cost).toFixed(2));
}

// ---------- main ----------

async function run(sp: string) {
  const t = Date.now();
  if (STEP === 'leads' || STEP === 'all') await stepLeads(sp);
  if (STEP === 'sources' || STEP === 'all') await stepSources(sp);
  if (STEP === 'extract' || STEP === 'all') await stepExtract(sp);
  if (STEP === 'confirm') await stepConfirm(sp);
  const left = (stage: WorkFile['stage']) => allFiles(sp).filter((f) => f.stage === stage).length;
  if (STEP === 'all') {
    // Follow replacement sources (fetch, extract and confirm them too), and try again any source a
    // step could not finish, for example after a "too many requests" answer. At most four rounds.
    for (let round = 0; round < 4; round++) {
      const queued = await stepConfirm(sp);
      if (queued === 0 && left('extracted') === 0) break;
      if (queued > 0) {
        await stepSources(sp);
        await stepExtract(sp);
      }
    }
  }
  if (STEP === 'doublecheck' || STEP === 'all') {
    await stepDoubleCheck(sp);
    if (left('pass1') > 0) await stepDoubleCheck(sp);
    if (left('extracted') + left('pass1') > 0) console.log(`[${sp}] NOT FINISHED: ${left('extracted')} source(s) await pass 1 and ${left('pass1')} await pass 2. Run the step again.`);
  }
  if (STEP === 'repair') await stepRepair(sp);
  if (STEP === 'publish' || STEP === 'all') await stepPublish(sp);
  if (STEP === 'summary') writeSummary(sp, allFiles(sp).filter((f) => f.stage === 'pass2'));
  stepStatus(sp);
  if (STEP !== 'status') console.log(`[${sp}] ${STEP} took ${Math.round((Date.now() - t) / 1000)}s`);
}

(async () => {
  if (STEP === 'record') return writeRecord();
  const which = flag('specialty', 'all')!;
  const list = which === 'all' ? SPECIALTIES : which.split(',');
  for (const sp of list) {
    if (!SPECIALTIES.includes(sp as any)) throw new Error(`Unknown specialty "${sp}" (the general internist has no knowledge base)`);
  }
  // Specialties run one after another: they share NCBI's request limit.
  for (const sp of list) await run(sp);
})().catch((err) => {
  console.error('FAILED', err);
  process.exit(1);
});
