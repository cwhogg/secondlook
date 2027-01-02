import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answeredQuestions, countsAsUpdate, followupCaseText, followupHistory, nothingNewSince, openRound, PENDING_UPDATE_MS, publicFollowup, unanswered } from './followup.ts';
import type { FollowupRound } from '../types/assistant';

const q = (id: string, text: string, extra: object = {}) => ({ id, round: 4, by: 'neurologist', text, why: 'It helps tell two things apart.', kind: 'yes_no' as const, ...extra });
const round = (n: number, asked: any[], answers: any[] = [], at = '2027-01-02T10:00:00.000Z'): FollowupRound => ({
  n,
  at,
  durationMs: 1000,
  specialists: [{ by: 'neurologist', focus: 'weakness in the hands', leading: [{ name: 'Condition A', likelihood: 40 }], enough: false }],
  asked,
  answers,
});
const a = (qid: string, value: string, extra: object = {}) => ({ qid, value, at: '2027-01-02T10:05:00.000Z', ...extra });

test('a set with a question waiting is the open one; an answered set is not', () => {
  const one = round(1, [q('r4_neurologist_0', 'Is your mouth often dry?'), q('r4_neurologist_1', 'Do your hands cramp?')], [a('r4_neurologist_0', 'yes')]);
  assert.equal(openRound([one])?.n, 1);
  assert.deepEqual(unanswered(one).map((x) => x.id), ['r4_neurologist_1']);
  one.answers.push(a('r4_neurologist_1', 'unsure') as any);
  assert.equal(openRound([one]), undefined);
  assert.equal(openRound([]), undefined);
});

test('answers become first-person lines; a bare "not sure" is kept as an answer but adds no line', () => {
  const one = round(
    1,
    [q('r4_neurologist_0', 'Is your mouth often dry?', { ifYes: 'My mouth is often dry.', ifNo: 'My mouth is not dry.' }), q('r4_neurologist_1', 'Do your hands cramp?'), q('r4_neurologist_2', 'Which hand is weaker?', { kind: 'choice', options: ['Left', 'Right'] })],
    [a('r4_neurologist_0', 'yes', { text: 'worse at night' }), a('r4_neurologist_1', 'unsure'), a('r4_neurologist_2', 'choice', { choice: 'Left' })],
  );
  const got = answeredQuestions([one]);
  assert.equal(got.length, 3);
  assert.equal(got[0].answer, 'Yes. worse at night');
  assert.equal(got[0].line, 'My mouth is often dry. worse at night.');
  assert.equal(got[1].answer, 'Not sure');
  assert.equal(got[1].line, null);
  assert.match(got[2].line!, /I answered: Left\./);
  const history = followupHistory([one]);
  assert.match(history, /^More details, given in answer to questions on 2027-01-02:\n- My mouth is often dry\./);
  assert.ok(!history.includes('cramp'));
});

test('the last answer to a question stands, and a line the history already holds is not written twice', () => {
  const one = round(1, [q('r4_neurologist_0', 'Is your mouth often dry?', { ifYes: 'My mouth is often dry.', ifNo: 'My mouth is not dry.' })], [a('r4_neurologist_0', 'yes'), a('r4_neurologist_0', 'no')]);
  assert.equal(answeredQuestions([one])[0].line, 'My mouth is not dry.');
  assert.equal(followupHistory([one], 'Earlier text.\n- My mouth is not dry.'), '');
  assert.equal(followupHistory([]), '');
});

test('an empty set with nothing added since is not asked for again; a new addition makes it worth asking', () => {
  const empty = round(2, [], [], '2027-01-03T10:00:00.000Z');
  assert.equal(nothingNewSince([empty], []), true);
  assert.equal(nothingNewSince([empty], [{ id: 'x', at: '2027-01-02T00:00:00.000Z', kind: 'note', text: 'old' }]), true);
  assert.equal(nothingNewSince([empty], [{ id: 'x', at: '2027-01-04T00:00:00.000Z', kind: 'note', text: 'new result' }]), false);
  assert.equal(nothingNewSince([round(1, [q('r4_neurologist_0', 'Q?')])], []), false);
  assert.equal(nothingNewSince([], []), false);
});

test('the browser is not told what a question is aimed at', () => {
  const one = round(1, [q('r4_neurologist_0', 'Is your mouth often dry?', { aim: 'rule_in', target: 'Condition A', rare: true, topic: 'dry mouth', separates: 'A from B' })], [a('r4_neurologist_0', 'yes')]);
  const pub = publicFollowup(one);
  assert.deepEqual(Object.keys(pub.questions[0]).sort(), ['by', 'id', 'kind', 'round', 'text', 'why']);
  assert.equal(pub.specialists[0].questionCount, 1);
  assert.deepEqual(pub.answered, ['r4_neurologist_0']);
  assert.equal(pub.round, 4);
});

test('the case text carries the report ranking, what was added, and what was already asked', () => {
  const one = round(1, [q('r4_neurologist_0', 'Is your mouth often dry?'), q('r4_neurologist_1', 'Do your hands cramp?')], [a('r4_neurologist_0', 'no')]);
  const text = followupCaseText({
    age: '41',
    sex: 'female',
    history: 'My hands have been weak for a year.',
    labs: [{ testName: 'CK', value: '410', unit: 'U/L' }],
    ranking: [{ name: 'Condition A', score: 62.4 }, { name: 'Condition B', score: 30 }],
    gaps: ['No nerve conduction study'],
    additions: [{ id: 'add_1', at: '2027-01-02T09:00:00.000Z', kind: 'note', text: 'My doctor ordered an EMG.' }],
    followups: [one],
  });
  assert.match(text, /Age: 41\. Sex at birth: female\./);
  assert.match(text, /1\. Condition A \(62\)\n2\. Condition B \(30\)/);
  assert.match(text, /it is not a probability/);
  assert.match(text, /CK: 410 U\/L/);
  assert.match(text, /- 2027-01-02: My doctor ordered an EMG\./);
  assert.match(text, /\(AI neurologist\) Is your mouth often dry\? -> No/);
  assert.match(text, /ASKED BUT NOT ANSWERED \(do not repeat\)\n- Do your hands cramp\?/);
});

test('a report counts as an update only when it follows the button, within two days, and is not the report it started from', () => {
  const now = Date.parse('2027-01-03T12:00:00.000Z');
  const pending = { fromRunId: 'req_old', at: '2027-01-03T11:00:00.000Z' };
  assert.equal(countsAsUpdate(pending, 'req_new', '2027-01-03T11:10:00.000Z', now), true);
  assert.equal(countsAsUpdate(pending, 'req_old', '2027-01-03T11:10:00.000Z', now), false);
  assert.equal(countsAsUpdate(pending, 'req_earlier', '2027-01-01T08:00:00.000Z', now), false);
  assert.equal(countsAsUpdate(undefined, 'req_new', '2027-01-03T11:10:00.000Z', now), false);
  assert.equal(countsAsUpdate(pending, 'req_new', undefined, Date.parse(pending.at) + PENDING_UPDATE_MS + 1), false);
});
