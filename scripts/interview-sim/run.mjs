// Plays made-up patients through the interview engine over HTTP, against a
// running dev server, and prints what the AI specialists asked and how long
// each part took. The patient's answers come from a model that is given the
// patient's full story and told to answer only what is asked.
//
//   node scripts/interview-sim/run.mjs [case ...] [--base http://localhost:3000] [--out file.json] [--mode v1|v2]
//
// --mode asks for one set of question rules by name (lib/interview/rules.ts);
// the server honours it outside production only. Without it the server decides.
//
// Spends real money: two rounds are ten specialist calls, plus small ones.
// Cases: maya, daniel, priya (scripts/interview-sim/cases.mjs). Made-up people.
import { readFileSync, writeFileSync } from 'node:fs';
import { CASES } from './cases.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : fallback; };
const BASE = flag('--base', 'http://localhost:3000');
const OUT = flag('--out', null);
const MODE = flag('--mode', null);
// --terse: the patient taps an answer and types nothing, as most visitors do.
const TERSE = args.includes('--terse') ? (args.splice(args.indexOf('--terse'), 1), true) : false;
const names = args.length ? args : Object.keys(CASES);

const env = Object.fromEntries(readFileSync(new URL('../../.env.local', import.meta.url), 'utf8').split('\n').map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]));

async function post(path, body) {
  const t0 = Date.now();
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${JSON.stringify(json).slice(0, 300)}`);
  return { json, ms: Date.now() - t0 };
}

async function round(id, body) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/interview/${id}/round`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok || !res.headers.get('content-type')?.includes('event-stream')) throw new Error(`round -> ${res.status} ${(await res.text()).slice(0, 300)}`);
  const events = [];
  let buffer = '';
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buffer.indexOf('\n\n')) >= 0) {
      const frame = buffer.slice(0, i); buffer = buffer.slice(i + 2);
      if (frame.startsWith('data: ')) events.push({ at: Date.now() - t0, ...JSON.parse(frame.slice(6)) });
    }
  }
  const last = events.at(-1);
  if (last?.type !== 'round') throw new Error(`round ended with ${JSON.stringify(last).slice(0, 300)}`);
  return { round: last.round, events, ms: Date.now() - t0 };
}

// The simulated patient. Anthropic only, like the rest of the test harness.
async function patientAnswer(c, q) {
  const options = q.kind === 'choice' ? `Options: ${q.options.join(' | ')}` : q.kind === 'yes_no' ? 'Answer yes, no, or unsure.' : 'Answer in a sentence.';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-5-5',
      max_tokens: 300,
      system: `You are playing a patient answering questions in an online medical interview. Your full situation is below. Answer ONLY the question asked, the way this person would, from what the situation says. If the situation does not say, answer "unsure". Add a few words of your own (under 20) only when a real person naturally would. Never mention a diagnosis.\n\nYOUR SITUATION\n${c.story}\n\nReply with JSON only: {"value":"yes|no|unsure|choice|text","choice":"<one of the options, for a choice question>","text":"<optional extra words, or your answer to an open question>"}`,
      messages: [{ role: 'user', content: `${q.text}\n${options}` }],
    }),
  });
  const data = await res.json();
  const raw = data?.content?.find((b) => b.type === 'text')?.text || '';
  try {
    const a = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    const value = ['yes', 'no', 'unsure', 'choice', 'text'].includes(a.value) ? a.value : 'unsure';
    return { qid: q.id, value: q.kind === 'yes_no' && !['yes', 'no', 'unsure'].includes(value) ? 'unsure' : value, choice: a.choice || undefined, text: TERSE && q.kind !== 'open' ? undefined : a.text || undefined };
  } catch {
    return { qid: q.id, value: 'unsure' };
  }
}

const results = [];
for (const name of names) {
  const c = CASES[name];
  if (!c) { console.log(`unknown case ${name}`); continue; }
  const r = { case: name, rounds: [] };
  console.log(`\n================ ${name}: ${c.who} ================`);
  const start = await post('/api/interview/start', { opening: c.opening, door: c.documents ? 'documents' : 'story', agreementVersion: '2026-12-31-interview-start-v1', ...(MODE ? { mode: MODE } : {}) });
  const id = start.json.id;
  r.urgentAtStart = start.json.urgent;
  for (const d of c.documents || []) await post(`/api/interview/${id}/document`, d);

  const panel = await post(`/api/interview/${id}/panel`, { openingAnswers: { age: c.age, sex: c.sex } });
  r.panelMs = panel.ms; r.panel = panel.json.panel.map((p) => p.label); r.tailored = panel.json.tailored;
  console.log(`panel in ${(panel.ms / 1000).toFixed(1)}s: ${r.panel.join(', ')}`);
  const openingAnswers = { age: c.age, sex: c.sex, onset: c.onset, affect: c.affect };
  if (panel.json.tailored) {
    const a = await patientAnswer(c, { id: 'tailored', kind: 'choice', text: panel.json.tailored.question, options: panel.json.tailored.options });
    openingAnswers.tailored = { question: panel.json.tailored.question, answer: [a.choice, a.text].filter(Boolean).join('. ') || a.value };
    console.log(`tailored: ${panel.json.tailored.question} [${panel.json.tailored.options.join(' | ')}] -> ${openingAnswers.tailored.answer}`);
  }

  let answers = [];
  for (let n = 1; n <= 3; n++) {
    const out = await round(id, { round: n, openingAnswers, answers });
    const done = out.events.filter((e) => e.type === 'specialist-done' || e.type === 'specialist-failed');
    console.log(`\n-- round ${n}: ${(out.ms / 1000).toFixed(1)}s total; specialists finished at ${done.map((e) => `${e.label} ${(e.at / 1000).toFixed(0)}s${e.type.endsWith('failed') ? ' FAILED' : ''}`).join(', ')}`);
    for (const s of out.round.specialists) console.log(`   ${s.label}: ${s.focus || ''} | considering: ${(s.leading || []).map((l) => `${l.name} ${l.likelihood}%`).join('; ') || '-'} | enough: ${s.enough}${s.failed ? ' | FAILED' : ''}`);
    answers = [];
    for (const q of out.round.questions) {
      const a = await patientAnswer(c, q);
      answers.push(a);
      console.log(`   Q (${q.by}${q.redFlag ? ', red flag: ' + q.redFlag : ''}): ${q.text}${q.kind === 'choice' ? ` [${q.options.join(' | ')}]` : ''}\n      why: ${q.why}\n      -> ${a.value}${a.choice ? ': ' + a.choice : ''}${a.text ? ' — ' + a.text : ''}`);
    }
    const saved = await post(`/api/interview/${id}/answer`, { answers });
    if (saved.json.urgent) console.log(`   URGENT ADVICE SHOWN: ${saved.json.urgent}`);
    r.rounds.push({ n, ms: out.ms, specialistSeconds: Object.fromEntries(done.map((e) => [e.label, Math.round(e.at / 1000)])), questions: out.round.questions.length, wants: out.round.wants, moreRounds: out.round.moreRounds, urgent: saved.json.urgent });
    console.log(`   documents wanted: ${out.round.wants.join(' · ') || '-'} | another round: ${out.round.moreRounds}`);
    if (!out.round.moreRounds) break;
  }
  const fin = await post(`/api/interview/${id}/finish`, {});
  r.historyChars = fin.json.keys.step2Data.primaryConcern.length; r.unknown = fin.json.unknown; r.id = id;
  console.log(`\n-- history (${r.historyChars} characters) --\n${fin.json.keys.step2Data.primaryConcern}\n-- onset ${fin.json.keys.step2Data.mainSymptomStart}, severity ${fin.json.keys.step2Data.severity}, lab values ${fin.json.keys.step3Data.labResults.length}`);
  r.history = fin.json.keys.step2Data.primaryConcern;
  // The full record (open on a local server): which rules ran, and every question proposed and asked, with what each was aimed at.
  try {
    const rec = (await (await fetch(`${BASE}/api/admin/interviews?id=${id}`)).json()).interview;
    r.mode = rec.mode || 'v1';
    r.asked = rec.rounds.flatMap((rd) => rd.asked.map((q) => { const a = rd.answers.find((x) => x.qid === q.id); return { round: rd.round, by: q.by, text: q.text, aim: q.aim, rare: q.rare, target: q.target, topic: q.topic, answer: a ? [a.value === 'choice' ? a.choice : a.value, a.text].filter(Boolean).join('. ') : null }; }));
    r.proposed = rec.rounds.map((rd) => rd.turns.reduce((n, t) => n + t.questions.length, 0));
    r.leading = rec.rounds.map((rd) => rd.turns.map((t) => ({ by: t.by, leading: t.leading, enough: t.enough })));
    console.log(`\n-- rules: ${r.mode}; proposed per round ${r.proposed.join(', ')}; asked ${r.asked.length}`);
  } catch (err) {
    console.log(`(could not read the record: ${err.message})`);
  }
  results.push(r);
}
if (OUT) writeFileSync(OUT, JSON.stringify(results, null, 2));
