/**
 * Judged grading for the std-50 benchmark cases.
 *
 * Why: the benchmark's own rank comes from two word-overlap matchers. They credited a
 * wrong-gene answer in one run and withheld credit from the right-gene answer in another
 * run of the same case, so gains and losses between runs could not be trusted.
 *
 * What this does instead:
 *  - Two models from different vendors, neither used to produce the ranking, read each
 *    answer against the true condition and give one of five verdicts.
 *  - Each is given catalogue facts for the true condition (other names, gene, parent
 *    groups) from the Mondo file, so a recent OMIM entry does not depend on its memory.
 *  - A verdict belongs to a (true condition, answer name) pair and is saved. Every run is
 *    scored from the same saved verdicts, so one name cannot be credited in one run and
 *    not in another.
 *  - Where the two judges disagree, the lower credit is used and the pair is listed.
 *
 * The judges see the truth. That is deliberate: this grader asks "was the answer right",
 * not "can a blind matcher find it". The Mondo grader (lib/grading/mondo-match.ts) stays
 * the truth-blind, published-method figure.
 *
 *   node scripts/judged-grading/run.cjs judge            judge every answer name not judged yet (paid)
 *   node scripts/judged-grading/run.cjs score            tables for every run, from the saved verdicts
 *   node scripts/judged-grading/run.cjs score --pair today,kb     plus a case-by-case comparison of two runs
 *
 * Needs the dev server (saved cases hold answers 6 to 10 of the older runs) and
 * scripts/mondo-data/mondo.json. Verdicts are kept in scripts/benchmark-data/judged-verdicts.json.
 * No clinician has reviewed any verdict.
 */
import fs from 'node:fs';
import path from 'node:path';
import { callAnthropic } from '../../lib/anthropic';
import { fetchWithResilience } from '../../lib/llm-retry';
import { MODELS } from '../../lib/models';

const ROOT = process.cwd();
const DATA = path.join(ROOT, 'scripts', 'benchmark-data');
const VERDICTS_FILE = path.join(DATA, 'judged-verdicts.json');
const SAVED_FILE = path.join(DATA, 'judged-saved-cases.json');
const MONDO_FILE = path.join(ROOT, 'scripts', 'mondo-data', 'mondo.json');
const BASE = process.env.BASE_URL || 'http://localhost:3000';

/** The two judges. Neither model takes part in producing a ranking. */
const JUDGES = { claude: MODELS.grader, second: MODELS.kbSecondReviewer } as const;

/** Runs of the std-50 cases: key, label, result files (later files replace earlier rows), pipeline version. */
const RUNS: Array<{ key: string; label: string; files: string[]; version: string }> = [
  { key: 'kb', label: 'v31.1.0 (catalogue names)', files: ['results.v31.1-std50.jsonl'], version: '31.1.0' },
  { key: 'today', label: '24 Dec v31.0.0', files: ['results.v31.0-std50.jsonl'], version: '31.0.0' },
  { key: 'dec', label: '5-6 Dec v30.2.0', files: ['results.v30.2-std50.jsonl', 'results.v30.2-std50-rerun6.jsonl'], version: '30.2.0' },
  { key: 'jun30', label: '24 Jun v30.0.0', files: ['results.v30-std50.jsonl'], version: '30.0.0' },
  { key: 'jun29', label: '24 Jun v29', files: ['results.v29-std50.jsonl'], version: '29.0.0' },
  { key: 'jun25', label: '15 Jun v25', files: ['results.v25-std50.jsonl'], version: '25.0.0' },
];

const VERDICTS = ['same', 'broader_group', 'different_subtype', 'feature_only', 'different'] as const;
type Verdict = (typeof VERDICTS)[number];
/** Credit a verdict earns: 2 = the condition itself, 1 = a group that contains it, 0 = neither. */
const CREDIT: Record<Verdict, 0 | 1 | 2> = { same: 2, broader_group: 1, different_subtype: 0, feature_only: 0, different: 0 };

interface Judgement { verdict: Verdict; why: string }
type VerdictTable = Record<string, Record<string, Partial<Record<keyof typeof JUDGES, Judgement>>>>;

const SYSTEM = `You are checking the answers of a diagnostic system against the confirmed diagnosis of a published case.

For each answer, decide how the condition it names relates to the true condition. Judge the name only: do not judge whether the answer was reasonable.

Verdicts:
- "same": the answer names the true condition itself, under any name: a catalogue synonym, an older name, an eponym, or a gene-based name. A gene-based name counts when the gene is the true condition's gene and the answer describes the same kind of condition.
- "broader_group": the answer names a group or umbrella that contains the true condition and does not commit to a different member of it.
- "different_subtype": the answer names a different specific member of a group the true condition belongs to: another numbered subtype, or the same picture caused by another gene.
- "feature_only": the answer names a finding, lesion or complication of the true condition, not the disease itself.
- "different": anything else, including a different condition caused by the same gene.

Rules:
- Use the catalogue facts given for the true condition. Do not rely on memory for which gene or number belongs to it.
- When an answer offers alternatives, judge the one it leads with. Text in brackets after a name qualifies that name; it does not replace it.
- A subtype number or gene that differs from the true one makes the answer "different_subtype", however similar the names.
- When unsure between two verdicts, give the lower credit ("same" is highest, then "broader_group", then the rest).

Return JSON only: {"verdicts":[{"n":1,"verdict":"same","why":"at most 12 words"}]} with one entry for every numbered answer.`;

// ---------- data ----------

const readRows = (file: string): any[] =>
  fs.existsSync(path.join(DATA, file)) ? fs.readFileSync(path.join(DATA, file), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];

function rowsOf(run: (typeof RUNS)[number]): Map<string, any> {
  const m = new Map<string, any>();
  for (const f of run.files) for (const r of readRows(f)) m.set(r.ppkt_id, r);
  return m;
}

/** The 50 cases and their true conditions, from the first run file that has all of them. */
function cases(): Array<{ id: string; omim: string; label: string }> {
  const rows = readRows('results.v31.0-std50.jsonl');
  return rows.map((r) => ({ id: r.ppkt_id, omim: r.groundTruth[0].id, label: r.groundTruth[0].label }));
}

interface Saved { ppkt: string; v: string; createdAt: string; names: string[] }

async function savedCases(ids: Set<string>, refetch: boolean): Promise<Saved[]> {
  if (fs.existsSync(SAVED_FILE) && !refetch) return JSON.parse(fs.readFileSync(SAVED_FILE, 'utf8'));
  const versions = new Set(RUNS.map((r) => r.version));
  const out: Saved[] = [];
  let total = Infinity;
  for (let offset = 0; offset < total; offset += 300) {
    const res = await fetch(`${BASE}/api/admin/test-cases?limit=300&offset=${offset}`);
    if (!res.ok) throw new Error(`saved cases: ${res.status} from ${BASE}`);
    const j: any = await res.json();
    total = j.pagination?.total ?? 0;
    for (const t of j.testCases || []) {
      const v = t.pipelineResult?.pipelineMetadata?.pipelineVersion;
      if (!ids.has(t.categoryHint) || (t.evalRunMode && t.evalRunMode !== 'secondlook') || !versions.has(v)) continue;
      out.push({ ppkt: t.categoryHint, v, createdAt: t.createdAt, names: (t.pipelineResult.differentialDiagnoses || []).slice(0, 10).map((d: any) => d.diagnosis) });
    }
    if (!(j.testCases || []).length) break;
  }
  fs.writeFileSync(SAVED_FILE, JSON.stringify(out));
  return out;
}

/** The ten answers of one run on one case: from the row when it has them, else from the saved case of that run. */
function answersOf(row: any, version: string, saved: Saved[]): { names: string[]; complete: boolean } {
  if (Array.isArray(row.top10) && row.top10.length) return { names: row.top10.slice(0, 10), complete: true };
  const first = (row.topDiagnoses || [])[0];
  const mine = saved.filter((s) => s.ppkt === row.ppkt_id && s.v === version);
  const t = Date.parse(row.runTimestamp || '');
  const match = mine.find((s) => s.names[0] === first) || mine.find((s) => Math.abs(Date.parse(s.createdAt) - t) < 15 * 60 * 1000);
  if (match) return { names: match.names, complete: true };
  return { names: (row.topDiagnoses || []).slice(0, 10), complete: false };
}

// ---------- catalogue facts for the true condition ----------

function catalogueFacts(omimIds: string[]): Map<string, string> {
  const out = new Map<string, string>();
  if (!fs.existsSync(MONDO_FILE)) {
    console.warn(`No ${MONDO_FILE}: judging without catalogue facts.`);
    return out;
  }
  const g = JSON.parse(fs.readFileSync(MONDO_FILE, 'utf8')).graphs[0];
  const short = (u: string) => u.split('/').pop()!;
  const label = new Map<string, string>(g.nodes.map((n: any) => [short(n.id), n.lbl]));
  const parents = new Map<string, string[]>(), genes = new Map<string, string[]>();
  for (const e of g.edges) {
    const s = short(e.sub), o = short(e.obj);
    if (e.pred === 'is_a') parents.set(s, [...(parents.get(s) || []), o]);
    if (short(e.pred) === 'RO_0004003') genes.set(s, [...(genes.get(s) || []), label.get(o) || o]);
  }
  const wanted = new Map(omimIds.map((o) => [o.replace(/\D/g, ''), o]));
  for (const n of g.nodes) {
    const id = short(n.id);
    if (!id.startsWith('MONDO_')) continue;
    const omim = (n.meta?.basicPropertyValues || [])
      .filter((b: any) => b.pred.endsWith('core#exactMatch') && b.val.includes('omim.org/entry/'))
      .map((b: any) => b.val.split('/').pop());
    const hit = omim.find((o: string) => wanted.has(o));
    if (!hit) continue;
    const names = (n.meta?.synonyms || []).filter((s: any) => s.pred === 'hasExactSynonym').map((s: any) => s.val).slice(0, 14);
    const up = (parents.get(id) || []).flatMap((p) => [p, ...(parents.get(p) || [])]);
    const groups = [...new Set(up.map((p) => label.get(p)).filter(Boolean))].slice(0, 8);
    out.set(wanted.get(hit)!, [
      `Catalogue name: ${n.lbl}`,
      names.length ? `Other names: ${names.join('; ')}` : '',
      (genes.get(id) || []).length ? `Gene: ${[...new Set(genes.get(id))].join(', ')}` : 'Gene: not recorded in the catalogue',
      groups.length ? `Belongs to these groups: ${groups.join('; ')}` : '',
    ].filter(Boolean).join('\n'));
  }
  return out;
}

// ---------- the two judges ----------

function parseVerdicts(raw: any, count: number): Judgement[] {
  const list = Array.isArray(raw?.verdicts) ? raw.verdicts : [];
  const out: Judgement[] = [];
  for (let n = 1; n <= count; n++) {
    const v = list.find((x: any) => Number(x?.n) === n);
    if (!v || !VERDICTS.includes(v.verdict)) throw new Error(`answer ${n}: no valid verdict in the reply`);
    out.push({ verdict: v.verdict, why: String(v.why || '').slice(0, 160) });
  }
  return out;
}

async function askClaude(prompt: string, count: number): Promise<Judgement[]> {
  const res = await callAnthropic({ systemPrompt: SYSTEM, userPrompt: prompt, maxTokens: 8000, temperature: 0, model: JUDGES.claude });
  usage.claudeIn += res.tokensIn; usage.claudeOut += res.tokensOut;
  return parseVerdicts(res.content, count);
}

async function askSecond(prompt: string, count: number): Promise<Judgement[]> {
  const res = await fetchWithResilience(
    'https://api.openai.com/v1/chat/completions',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: JUDGES.second,
        reasoning_effort: 'medium',
        max_completion_tokens: 16000,
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
      }),
    },
    { timeoutMs: 240_000, maxRetries: 3, label: `openai:${JUDGES.second}` },
  );
  if (!res.ok) throw new Error(`second judge: OpenAI ${res.status} ${(await res.text()).slice(0, 200)}`);
  const data: any = await res.json();
  usage.secondIn += data.usage?.prompt_tokens || 0; usage.secondOut += data.usage?.completion_tokens || 0;
  return parseVerdicts(JSON.parse(data.choices?.[0]?.message?.content || '{}'), count);
}

const usage = { claudeIn: 0, claudeOut: 0, secondIn: 0, secondOut: 0 };

// ---------- steps ----------

const loadVerdicts = (): VerdictTable => (fs.existsSync(VERDICTS_FILE) ? JSON.parse(fs.readFileSync(VERDICTS_FILE, 'utf8')) : {});

async function judge(refetch: boolean) {
  const all = cases();
  const saved = await savedCases(new Set(all.map((c) => c.id)), refetch);
  const table = loadVerdicts();
  // Every answer name any run gave for a case, including runs and reruns that no result file points at.
  const namesFor = new Map<string, Set<string>>();
  const add = (omim: string, n: string) => { if (n) namesFor.set(omim, (namesFor.get(omim) || new Set()).add(n)); };
  const omimOf = new Map(all.map((c) => [c.id, c.omim]));
  for (const s of saved) for (const n of s.names) add(omimOf.get(s.ppkt)!, n);
  for (const run of RUNS) for (const [id, row] of rowsOf(run)) if (omimOf.has(id)) for (const n of row.top10 || row.topDiagnoses || []) add(omimOf.get(id)!, typeof n === 'string' ? n : n?.diagnosis);

  const truths = [...new Map(all.map((c) => [c.omim, c.label])).entries()];
  const facts = catalogueFacts(truths.map(([o]) => o));
  let judged = 0, failed = 0;
  const work = truths.map(([omim, label]) => async () => {
    table[omim] ||= {};
    for (const who of ['claude', 'second'] as const) {
      const todo = [...(namesFor.get(omim) || [])].filter((n) => !table[omim][n]?.[who]);
      // Sixty names a call keeps every reply well inside its length limit.
      for (let i = 0; i < todo.length; i += 60) {
        const batch = todo.slice(i, i + 60);
        const prompt = `True condition: ${label} [${omim}]\n${facts.get(omim) || 'No catalogue facts available.'}\n\nAnswers:\n${batch.map((n, k) => `${k + 1}. ${n}`).join('\n')}`;
        try {
          const verdicts = who === 'claude' ? await askClaude(prompt, batch.length) : await askSecond(prompt, batch.length);
          batch.forEach((n, k) => { (table[omim][n] ||= {})[who] = verdicts[k]; });
          judged += batch.length;
        } catch (err) {
          failed += batch.length;
          console.warn(`  ${label} (${who}): ${(err as Error).message.slice(0, 140)}`);
        }
        fs.writeFileSync(VERDICTS_FILE, JSON.stringify(table, null, 1));
      }
    }
  });
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < work.length) await work[next++](); }));
  // Opus 4.7 is $5 / $25 per million tokens; gpt-6.2-sol $2 / $10 (lib/pipeline/budget.ts keeps the live prices).
  const cost = (usage.claudeIn * 5 + usage.claudeOut * 25 + usage.secondIn * 2 + usage.secondOut * 10) / 1e6;
  console.log(`Judged ${judged} name-readings (${failed} failed and will be retried on the next run). Tokens: Claude ${usage.claudeIn}/${usage.claudeOut}, second ${usage.secondIn}/${usage.secondOut}. About $${cost.toFixed(2)}.`);
}

interface Scored { exact: number | null; group: number | null; disputed: string[]; unjudged: number; complete: boolean }

function scoreCase(omim: string, names: string[], table: VerdictTable, complete: boolean): Scored {
  const s: Scored = { exact: null, group: null, disputed: [], unjudged: 0, complete };
  names.forEach((n, i) => {
    const j = table[omim]?.[n];
    if (!j?.claude || !j?.second) { s.unjudged++; return; }
    const a = CREDIT[j.claude.verdict], b = CREDIT[j.second.verdict];
    if (a !== b) s.disputed.push(`#${i + 1} ${n}  [${JUDGES.claude}: ${j.claude.verdict}; ${JUDGES.second}: ${j.second.verdict}]`);
    const credit = Math.min(a, b); // a disagreement earns the lower credit
    if (credit === 2 && s.exact === null) s.exact = i + 1;
    if (credit >= 1 && s.group === null) s.group = i + 1;
  });
  return s;
}

async function score(pair: string[] | null) {
  const all = cases();
  const saved: Saved[] = fs.existsSync(SAVED_FILE) ? JSON.parse(fs.readFileSync(SAVED_FILE, 'utf8')) : [];
  const table = loadVerdicts();
  const byRun = new Map<string, Map<string, Scored>>();
  const at = (xs: Array<number | null>, k: number) => xs.filter((x) => x !== null && x <= k).length;
  console.log('RUN | cases | condition itself: Top-1 / 3 / 5 / 10 | itself or its group: Top-1 / 3 / 5 / 10 | disputed answers | answers not judged | cases with only five answers');
  for (const run of RUNS) {
    const rows = rowsOf(run);
    const scored = new Map<string, Scored>();
    for (const c of all) {
      const row = rows.get(c.id);
      if (!row || (row.status && row.status !== 'completed')) continue;
      const a = answersOf(row, run.version, saved);
      scored.set(c.id, scoreCase(c.omim, a.names, table, a.complete));
    }
    byRun.set(run.key, scored);
    if (!scored.size) continue;
    const v = [...scored.values()];
    const line = (f: 'exact' | 'group') => [1, 3, 5, 10].map((k) => at(v.map((x) => x[f]), k)).join(' / ');
    console.log(`${run.label} | ${v.length} | ${line('exact')} | ${line('group')} | ${v.reduce((n, x) => n + x.disputed.length, 0)} | ${v.reduce((n, x) => n + x.unjudged, 0)} | ${v.filter((x) => !x.complete).length}`);
  }
  if (!pair) return;
  const [a, b] = pair.map((k) => byRun.get(k));
  if (!a || !b) throw new Error(`--pair takes two of: ${RUNS.map((r) => r.key).join(', ')}`);
  const shared = all.filter((c) => a.has(c.id) && b.has(c.id));
  const r = (x: number | null) => (x === null ? '-' : String(x));
  console.log(`\n${pair[0]} against ${pair[1]}, ${shared.length} cases in both. Rank of the condition itself / of the condition or its group.`);
  for (const [key, m] of [[pair[0], a], [pair[1], b]] as const) {
    const on = (f: 'exact' | 'group') => [1, 3, 5, 10].map((k) => at(shared.map((c) => m.get(c.id)![f]), k)).join(' / ');
    console.log(`  ${key} on these cases | condition itself ${on('exact')} | itself or its group ${on('group')}`);
  }
  for (const f of ['exact', 'group'] as const) for (const k of [1, 10]) {
    let gained = 0, lost = 0;
    for (const c of shared) { const x = a.get(c.id)![f], y = b.get(c.id)![f]; const hx = x !== null && x <= k, hy = y !== null && y <= k; if (hx && !hy) gained++; if (!hx && hy) lost++; }
    console.log(`  ${f === 'exact' ? 'condition itself' : 'itself or its group'}, Top-${k}: ${pair[0]} has ${gained} that ${pair[1]} lacks; ${pair[1]} has ${lost} that ${pair[0]} lacks`);
  }
  console.log('\nCases that differ:');
  for (const c of shared) {
    const x = a.get(c.id)!, y = b.get(c.id)!;
    if (x.exact === y.exact && x.group === y.group) continue;
    console.log(`  ${c.label}: ${pair[0]} ${r(x.exact)}/${r(x.group)}   ${pair[1]} ${r(y.exact)}/${r(y.group)}`);
  }
  const disputes = shared.flatMap((c) => [...a.get(c.id)!.disputed.map((d) => `${c.label} (${pair[0]}): ${d}`), ...b.get(c.id)!.disputed.map((d) => `${c.label} (${pair[1]}): ${d}`)]);
  console.log(`\nAnswers the two judges credited differently (${disputes.length}; the lower credit was used):`);
  for (const d of disputes) console.log('  ' + d);
}

async function main() {
  const args = process.argv.slice(2);
  const step = args[0];
  const pairArg = args.includes('--pair') ? args[args.indexOf('--pair') + 1] : null;
  if (step === 'judge') await judge(args.includes('--refetch'));
  else if (step === 'score') await score(pairArg ? pairArg.split(',') : null);
  else console.log('Usage: node scripts/judged-grading/run.cjs <judge|score> [--refetch] [--pair today,dec]');
}

main().catch((err) => { console.error(err); process.exit(1); });
