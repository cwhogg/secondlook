import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redFlagForAnswer, redFlagsInText, RED_FLAG_ADVICE } from './red-flags.ts';
import { anotherRound, distinctWants, pickQuestions, questionKey } from './rules.ts';
import { answerLine, compileInterview, intakeKeys, HISTORY_MAX } from './compile.ts';

const q = (id: string, by: string, text: string, extra: Record<string, unknown> = {}) =>
  ({ id, round: 1, by, text, why: 'because', kind: 'yes_no' as const, ...extra });
const turn = (by: string, questions: ReturnType<typeof q>[], extra: Record<string, unknown> = {}) =>
  ({ by, durationMs: 1, leading: [], questions, enough: false, ...extra });
const at = '2026-12-31T00:00:00.000Z';

// ---------------------------------------------------------------- red flags
test('urgent words in free text are found, whatever the wording', () => {
  assert.deepEqual(redFlagsInText('I’ve choked on drinks a few times'), ['breathing_swallowing']);
  assert.deepEqual(redFlagsInText('tight chest pain when I climb stairs'), ['chest_pain']);
  assert.deepEqual(redFlagsInText('I fainted twice and my speech was slurred — slurred speech for an hour'), ['stroke', 'severe_other']);
  assert.deepEqual(redFlagsInText('sometimes I think about killing myself'), ['self_harm']);
  assert.deepEqual(redFlagsInText('my knees ache in the morning'), []);
  assert.deepEqual(redFlagsInText(''), []);
});

test('a yes to a tagged question is a red flag; a no is not', () => {
  const tagged = { redFlag: 'breathing_swallowing' as const };
  assert.equal(redFlagForAnswer(tagged, { value: 'yes' }), 'breathing_swallowing');
  assert.equal(redFlagForAnswer(tagged, { value: 'no' }), null);
  assert.equal(redFlagForAnswer(tagged, { value: 'unsure' }), null);
  assert.equal(redFlagForAnswer(null, { value: 'no', text: 'but I do get chest pain' }), 'chest_pain');
});

test('each urgent message is shown once per interview', () => {
  const tagged = { redFlag: 'chest_pain' as const };
  assert.equal(redFlagForAnswer(tagged, { value: 'yes' }, ['chest_pain']), null);
  assert.equal(redFlagForAnswer(tagged, { value: 'yes', text: 'and I passed out' }, ['chest_pain']), 'severe_other');
});

test('every category has advice that tells the visitor what to do', () => {
  for (const advice of Object.values(RED_FLAG_ADVICE)) {
    assert.ok(advice.title.length > 5);
    assert.match(advice.body, /emergency|crisis/i);
  }
});

// ---------------------------------------------------------------- rules
test('the interview stops after two rounds', () => {
  assert.equal(anotherRound(2, [turn('a', [q('1', 'a', 'x?')])]), false);
});

test('a second round runs unless most specialists say they have enough', () => {
  const t = (enough: boolean) => turn('s', [q('1', 's', 'x?')], { enough });
  assert.equal(anotherRound(1, [t(false), t(false), t(true), t(true), t(false)]), true);
  assert.equal(anotherRound(1, [t(true), t(true), t(true), t(false), t(false)]), false);
  assert.equal(anotherRound(1, [t(true), t(true), t(false), t(false)]), true, 'a tie is not "most"');
});

test('failed specialists do not count toward stopping, and no replies means stop', () => {
  const failed = turn('s', [], { error: 'timeout' });
  assert.equal(anotherRound(1, [failed, failed]), false);
  assert.equal(anotherRound(1, [failed, turn('a', [q('1', 'a', 'x?')], { enough: true })]), false);
  assert.equal(anotherRound(1, [failed, turn('a', [q('1', 'a', 'x?')], { enough: false })]), true);
});

test('questions are kept in the selector’s order, then by taking turns', () => {
  const turns = [
    turn('neuro', [q('n1', 'neuro', 'Does it tire?'), q('n2', 'neuro', 'Dry mouth?'), q('n3', 'neuro', 'Worse in heat?')]),
    turn('eye', [q('e1', 'eye', 'Cover one eye?')]),
    turn('gen', [q('g1', 'gen', 'Family history?'), q('g2', 'gen', 'As a child?')]),
  ];
  assert.deepEqual(pickQuestions(turns, [], ['g2', 'n2']).map((x) => x.id), ['g2', 'n2', 'n1', 'e1', 'g1']);
  assert.deepEqual(pickQuestions(turns, [], [], 3).map((x) => x.id), ['n1', 'e1', 'g1']);
});

test('a question already asked, or proposed twice, is not asked again', () => {
  const turns = [
    turn('neuro', [q('n1', 'neuro', 'Is your mouth often dry?'), q('n2', 'neuro', 'Worse in heat?')]),
    turn('immuno', [q('i1', 'immuno', 'is your mouth often DRY')]),
  ];
  const asked = [q('old', 'neuro', 'Worse in heat')];
  assert.deepEqual(pickQuestions(turns, asked, ['i1', 'n1', 'n2', 'missing']).map((x) => x.id), ['i1']);
  assert.equal(questionKey('  Is it — worse?  '), 'is it worse');
});

test('the same document asked for in different words is listed once', () => {
  assert.deepEqual(
    distinctWants([
      'Last month’s urine test report showing how much protein was found',
      'The report from last month’s urine test showing how much protein was found',
      'The report of your brain MRI',
      'Any kidney blood tests',
    ]),
    ['Last month’s urine test report showing how much protein was found', 'The report of your brain MRI'],
  );
  assert.deepEqual(distinctWants(['', '  ']), []);
});

// ---------------------------------------------------------------- compile
const yesNo = q('q1', 'neuro', 'Does a muscle get weaker with use?', { ifYes: 'My muscles get weaker the more I use them', ifNo: 'My muscles do not get weaker with use' });

test('a yes or no becomes the patient’s own statement, with anything they added', () => {
  assert.equal(answerLine(yesNo, { qid: 'q1', value: 'yes', at }), 'My muscles get weaker the more I use them.');
  assert.equal(answerLine(yesNo, { qid: 'q1', value: 'no', text: 'only my legs feel heavy', at }), 'My muscles do not get weaker with use. only my legs feel heavy.');
});

test('a question with no statements still records the question and the answer', () => {
  assert.equal(answerLine(q('q2', 'x', 'Is your mouth dry?'), { qid: 'q2', value: 'no', at }), 'Asked "Is your mouth dry?", I answered no.');
});

test('"not sure" with nothing typed is not a finding', () => {
  assert.equal(answerLine(yesNo, { qid: 'q1', value: 'unsure', at }), null);
  assert.match(answerLine(yesNo, { qid: 'q1', value: 'unsure', text: 'maybe in the evenings', at })!, /I was not sure\. maybe in the evenings\./);
});

test('the history holds the opening words, the basics, every answer and document text', () => {
  const out = compileInterview({
    opening: 'My eyelids droop by evening.',
    openingAnswers: { age: '31', sex: 'female', onset: '3-6-months', affect: 2, tailored: { question: 'Have you had any tests?', answer: 'A brain MRI, normal' } },
    questions: [yesNo, q('q2', 'eye', 'Is your mouth often dry?', { ifNo: 'My mouth is not dry' }), q('q3', 'gen', 'Any family history?')],
    answers: [
      { qid: 'q1', value: 'yes', at },
      { qid: 'q2', value: 'no', at },
      { qid: 'q3', value: 'unsure', at },
    ],
    documents: [{ name: 'Clinic letter', text: 'Seen in clinic. No rash.', addedAt: at }, { name: 'Labs', labs: [{ testName: 'CRP', value: '28' }], addedAt: at }],
  });
  assert.match(out.history, /^My eyelids droop by evening\./);
  assert.match(out.history, /This began three to six months ago\. Asked/);
  assert.doesNotMatch(out.history, /daily life/, 'the effect on daily life travels as the severity number');
  assert.match(out.history, /Asked "Have you had any tests\?", I answered: A brain MRI, normal\./);
  assert.match(out.history, /- My muscles get weaker the more I use them\.\n- My mouth is not dry\./);
  assert.match(out.history, /I am not sure about: Any family history\?/);
  assert.match(out.history, /--- From uploaded document: Clinic letter ---\n\nSeen in clinic\. No rash\./);
  assert.doesNotMatch(out.history, /CRP/, 'lab values travel as lab results, not as text');
  assert.equal(out.onset, '3-6-months');
  assert.equal(out.severity, 7);
  assert.deepEqual(out.unknown, ['Any family history?']);
  assert.equal(out.truncated, false);
});

test('a changed answer replaces the earlier one', () => {
  const out = compileInterview({ opening: 'x', openingAnswers: {}, questions: [yesNo], answers: [{ qid: 'q1', value: 'yes', at }, { qid: 'q1', value: 'no', at }], documents: [] });
  assert.match(out.history, /do not get weaker/);
  assert.doesNotMatch(out.history, /get weaker the more/);
});

test('nothing answered still gives a usable history, and unknown onset stays blank', () => {
  const out = compileInterview({ opening: 'My hands burn.', openingAnswers: { onset: 'nonsense' }, questions: [], answers: [], documents: [] });
  assert.equal(out.history, 'My hands burn.');
  assert.equal(out.onset, '');
  assert.equal(out.severity, 5);
});

test('a history longer than the intake allows is cut and flagged', () => {
  const out = compileInterview({ opening: 'x', openingAnswers: {}, questions: [], answers: [], documents: [{ name: 'Records', text: 'y'.repeat(HISTORY_MAX + 10), addedAt: at }] });
  assert.equal(out.history.length, HISTORY_MAX);
  assert.equal(out.truncated, true);
});

test('the intake keys carry demographics, the history and lab values', () => {
  const compiled = compileInterview({ opening: 'x', openingAnswers: { onset: '1-3-months', affect: 0 }, questions: [], answers: [], documents: [] });
  const keys = intakeKeys({ compiled, openingAnswers: { age: '6', ageUnit: 'weeks', sex: 'male', onset: '1-3-months', affect: 0 }, documents: [{ name: 'Labs', labs: [{ testName: 'CRP', value: '28' }], addedAt: at }] });
  assert.deepEqual(keys.step1Data, { age: '6', ageUnit: 'weeks', biologicalSex: 'male' });
  assert.deepEqual(keys.step2Data, { primaryConcern: compiled.history, mainSymptomStart: '1-3-months', severity: 3 });
  assert.deepEqual(keys.step3Data, { labResults: [{ testName: 'CRP', value: '28' }], photos: [], documents: [] });
  assert.deepEqual(keys.step5Data, { clarifications: '' });
});
