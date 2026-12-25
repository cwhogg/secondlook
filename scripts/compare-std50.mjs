#!/usr/bin/env node
/**
 * Before/after comparison for the specialist-knowledge work
 * (docs/specialist-knowledge-plan.md, section 6). Reads benchmark result files
 * written by scripts/run-benchmark.mjs and applies the "materially worse" rule.
 *
 *   node scripts/compare-std50.mjs --before <file> --after <file> [--history <file> ...]
 *
 * --before   the run to compare against (same model versions as the after-run)
 * --after    the run with the change
 * --history  earlier runs of the same cases (repeatable). A case right in the
 *            before-run AND in every history run is a "stable hit": losing one is
 *            stronger evidence of harm than a loss among cases that flip between runs.
 *
 * Files are looked up in scripts/benchmark-data/ unless given as a path. If a
 * case appears more than once in a file, its last row is used (reruns are appended).
 *
 * The thresholds below are Claude's working definition (2026-12-13); the owner can change them.
 */
import { readFileSync, existsSync } from 'fs';

const RULE = {
  maxStableTop10Lost: 2,
  maxStableTop1Lost: 3,
  maxTop10Drop: 3,
  maxTop1Drop: 6,
};

const args = process.argv.slice(2);
const all = (name) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
const one = (name) => all(name)[0];
const resolve = (f) => (existsSync(f) ? f : new URL(`./benchmark-data/${f}`, import.meta.url).pathname);

function load(file) {
  const rows = new Map();
  for (const line of readFileSync(resolve(file), 'utf8').split('\n').filter(Boolean)) {
    const r = JSON.parse(line);
    rows.set(r.ppkt_id, r);
  }
  return rows;
}
const rank = (r) => (r && r.status === 'completed' && typeof r.correctRank === 'number' ? r.correctRank : null);
const within = (r, n) => rank(r) !== null && rank(r) <= n;
const median = (xs) => {
  const s = xs.filter((x) => typeof x === 'number').sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

if (!one('before') || !one('after')) {
  console.error('usage: node scripts/compare-std50.mjs --before <file> --after <file> [--history <file> ...]');
  process.exit(1);
}
const before = load(one('before'));
const after = load(one('after'));
const history = all('history').map(load);
const ids = [...before.keys()].filter((id) => after.has(id));
const onlyBefore = [...before.keys()].filter((id) => !after.has(id));
const onlyAfter = [...after.keys()].filter((id) => !before.has(id));

const errorsB = ids.filter((id) => before.get(id).status !== 'completed');
const errorsA = ids.filter((id) => after.get(id).status !== 'completed');

const count = (rows, n) => ids.filter((id) => within(rows.get(id), n)).length;
const line = (label, n) => {
  const b = count(before, n);
  const a = count(after, n);
  const gained = ids.filter((id) => !within(before.get(id), n) && within(after.get(id), n));
  const lost = ids.filter((id) => within(before.get(id), n) && !within(after.get(id), n));
  console.log(`${label.padEnd(8)} before ${String(b).padStart(2)}/${ids.length}   after ${String(a).padStart(2)}/${ids.length}   change ${a - b >= 0 ? '+' : ''}${a - b}   (gained ${gained.length}, lost ${lost.length})`);
  return { b, a, gained, lost };
};

console.log(`Cases in both runs: ${ids.length}${onlyBefore.length ? ` (${onlyBefore.length} only in before)` : ''}${onlyAfter.length ? ` (${onlyAfter.length} only in after)` : ''}`);
console.log(`Versions: before ${[...new Set(ids.map((id) => before.get(id).pipelineVersion))].join(', ')} → after ${[...new Set(ids.map((id) => after.get(id).pipelineVersion))].join(', ')}`);
console.log(`Runs that errored: before ${errorsB.length}, after ${errorsA.length}${errorsA.length ? ` (${errorsA.join(', ')})` : ''}`);
console.log('');
const t1 = line('Top-1', 1);
const t3 = line('Top-3', 3);
line('Top-5', 5);
const t10 = line('Top-10', 10);

// Average rank over the cases found in the top ten by both runs.
const bothFound = ids.filter((id) => within(before.get(id), 10) && within(after.get(id), 10));
if (bothFound.length) {
  const avg = (rows) => (bothFound.reduce((n, id) => n + rank(rows.get(id)), 0) / bothFound.length).toFixed(2);
  console.log(`Average rank where both runs found the answer (${bothFound.length} cases): before ${avg(before)}, after ${avg(after)}`);
}

// Stable hits: right in the before-run and in every history run.
const stable = (n) => ids.filter((id) => within(before.get(id), n) && history.every((h) => within(h.get(id), n)));
const stable1 = stable(1);
const stable10 = stable(10);
const lostStable1 = stable1.filter((id) => !within(after.get(id), 1));
const lostStable10 = stable10.filter((id) => !within(after.get(id), 10));
console.log('');
console.log(`Stable hits (right in the before-run${history.length ? ` and ${history.length} earlier run${history.length === 1 ? '' : 's'}` : ''}):`);
console.log(`  Top-1:  ${stable1.length} stable, ${lostStable1.length} lost${lostStable1.length ? `: ${lostStable1.join(', ')}` : ''}`);
console.log(`  Top-10: ${stable10.length} stable, ${lostStable10.length} lost${lostStable10.length ? `: ${lostStable10.join(', ')}` : ''}`);

// Did any specialist propose the right diagnosis? Only for runs that recorded specialist proposals.
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const proposed = (r) => {
  if (!r?.specialists?.some((s) => s.hypotheses?.length)) return null;
  const gts = (r.groundTruth || []).map((g) => norm(g.label)).filter((g) => g.length >= 6);
  return r.specialists.some((s) => (s.hypotheses || []).some((h) => gts.some((g) => norm(h).includes(g) || (norm(h).length >= 8 && g.includes(norm(h))))));
};
const recall = (rows) => {
  const known = ids.map((id) => proposed(rows.get(id))).filter((x) => x !== null);
  return known.length ? `${known.filter(Boolean).length}/${known.length}` : 'not recorded';
};
console.log('');
console.log(`A specialist proposed the right diagnosis by name (name match only, undercounts synonyms): before ${recall(before)}, after ${recall(after)}`);

// Misses in the after-run, by where the answer was lost.
const misses = ids.filter((id) => !within(after.get(id), 10) && after.get(id).status === 'completed');
const where = { 'proposed by a specialist but not in the final ten': 0, 'in the retrieved profiles shown in the run record, not proposed': 0, 'neither retrieved nor proposed': 0, 'not recorded': 0 };
for (const id of misses) {
  const r = after.get(id);
  const p = proposed(r);
  if (p === null) where['not recorded']++;
  else if (p) where['proposed by a specialist but not in the final ten']++;
  else {
    const gts = (r.groundTruth || []).map((g) => norm(g.label));
    const retrieved = (r.retrievedNames || []).some((n) => gts.some((g) => norm(n) === g));
    where[retrieved ? 'in the retrieved profiles shown in the run record, not proposed' : 'neither retrieved nor proposed']++;
  }
}
console.log(`After-run misses (${misses.length}): ${Object.entries(where).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join('; ') || 'none'}`);

// Cost, time, lookups.
const afterRows = ids.map((id) => after.get(id)).filter((r) => r.status === 'completed');
const beforeRows = ids.map((id) => before.get(id)).filter((r) => r.status === 'completed');
const specialists = afterRows.flatMap((r) => r.specialists || []);
const calls = specialists.flatMap((s) => s.toolCalls || []);
const byTool = {};
for (const c of calls) {
  byTool[c.tool] ??= { calls: 0, withResults: 0, rejected: 0, errors: 0 };
  byTool[c.tool].calls++;
  if (c.results > 0) byTool[c.tool].withResults++;
  if (c.rejected) byTool[c.tool].rejected++;
  if (c.error) byTool[c.tool].errors++;
}
const distinct = (rows) => median(rows.map((r) => (r.specialists?.length ? new Set(r.specialists.flatMap((s) => (s.hypotheses || []).map(norm))).size : null)));
console.log('');
console.log(`Time per run (median): before ${median(beforeRows.map((r) => r.pipelineSec))}s, after ${median(afterRows.map((r) => r.pipelineSec))}s; slowest after-run ${Math.max(0, ...afterRows.map((r) => r.pipelineSec || 0))}s (limit 800s)`);
console.log(`Cost per run (pipeline's own estimate, median): before ${median(beforeRows.map((r) => r.costEstimate)) ?? 'not recorded'}, after ${median(afterRows.map((r) => r.costEstimate)) ?? 'not recorded'}`);
console.log(`Specialists that failed: before ${beforeRows.flatMap((r) => r.specialists || []).filter((s) => s.failed).length}, after ${specialists.filter((s) => s.failed).length}; answered without lookups after a lookup failure: ${specialists.filter((s) => s.fallback).length}`);
console.log(`Distinct diagnoses proposed per run (median): before ${distinct(beforeRows) ?? 'not recorded'}, after ${distinct(afterRows) ?? 'not recorded'}`);
console.log(`Lookups per specialist (median, specialists with lookups): ${median(specialists.filter((s) => s.specialty !== 'general-internist').map((s) => (s.toolCalls || []).length)) ?? 0}`);
for (const [tool, v] of Object.entries(byTool)) console.log(`  ${tool}: ${v.calls} calls, ${v.withResults} returned something, ${v.rejected} refused before sending, ${v.errors} failed`);
console.log(`Knowledge-base passages: given to ${specialists.filter((s) => s.knowledgeGiven > 0).length} of ${specialists.filter((s) => s.specialty !== 'general-internist').length} specialist calls; marked as applied in ${specialists.filter((s) => (s.knowledgeUsed || []).length > 0).length}; questionnaire assessments in ${specialists.filter((s) => (s.instruments || []).length > 0).length}`);

// The rule.
const reasons = [];
// The stable-hit clauses need at least one earlier run: without one, every before-hit counts as
// "stable" and ordinary run-to-run change trips them (June to December 2026 alone flipped 7 Top-1 hits).
if (history.length === 0) {
  console.log('');
  console.log('NOTE: no --history run given, so the stable-hit clauses of the rule are not applied.');
} else {
  if (lostStable10.length > RULE.maxStableTop10Lost) reasons.push(`${lostStable10.length} stable Top-10 hits lost (limit ${RULE.maxStableTop10Lost})`);
  if (lostStable1.length > RULE.maxStableTop1Lost) reasons.push(`${lostStable1.length} stable Top-1 hits lost (limit ${RULE.maxStableTop1Lost})`);
}
if (t10.b - t10.a > RULE.maxTop10Drop) reasons.push(`Top-10 fell by ${t10.b - t10.a} (limit ${RULE.maxTop10Drop})`);
if (t1.b - t1.a > RULE.maxTop1Drop) reasons.push(`Top-1 fell by ${t1.b - t1.a} (limit ${RULE.maxTop1Drop})`);
console.log('');
console.log(reasons.length ? `RESULT: MATERIALLY WORSE by the rule — ${reasons.join('; ')}.` : 'RESULT: no material harm seen on the accuracy rule.');
console.log('Guardrails to read by eye above: runs near the 800s limit, specialists failing more often, cost well above the before-run, outside searches refused for carrying the patient\'s words.');
console.log(`One ${ids.length}-case pair cannot show a small change in either direction. Top-3 changed by ${t3.a - t3.b >= 0 ? '+' : ''}${t3.a - t3.b}. For the headline any-credit figure, also grade both files with scripts/grade-eval-v4.ts.`);
