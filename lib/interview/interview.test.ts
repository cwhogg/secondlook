import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redFlagForAnswer, redFlagsInText, RED_FLAG_ADVICE } from './red-flags.ts';
import { anotherRound, closingRoundNeeded, distinctWants, pickQuestions, pickQuestionsV2, questionKey, questionsFor, repairRanking, roundsFor, sameQuestion } from './rules.ts';
import type { InterviewQuestion, SpecialistTurn } from './types.ts';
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

// ------------------------------------------------------------------ v2 question rules

const q2 = (id: string, by: string, text: string, extra: Partial<InterviewQuestion> = {}): InterviewQuestion => ({ id, round: 1, by, text, why: '', kind: 'yes_no', ...extra });
const turn2 = (by: string, questions: InterviewQuestion[], enough = false): SpecialistTurn => ({ by, durationMs: 0, leading: [], questions, enough });

test('v2: two wordings of one fact are recognised from their words', () => {
  // The two pairs from the case that led to these rules.
  assert.equal(sameQuestion('Does lying flat make you more short of breath than sitting up?', 'How does your breathing change when you go from sitting up to lying flat?'), true);
  assert.equal(sameQuestion('When does the tingling happen compared with the shortness of breath?', 'Does the tingling happen only when you feel short of breath?'), true);
  // Different facts that share ordinary words.
  assert.equal(sameQuestion('Does walking uphill reliably make you more short of breath?', 'Does lying flat make you more short of breath than sitting up?'), false);
  assert.equal(sameQuestion('Have you had carpal tunnel surgery on both wrists?', 'Have you had surgery on both knees?'), false);
});

test('v2: a fact is asked once, and rare rule-in questions get the first places', () => {
  const turns = [
    turn2('cardiologist', [q2('c1', 'cardiologist', 'How does your breathing change when you go from sitting up to lying flat?'), q2('c2', 'cardiologist', 'Do you feel pressure in the middle of your chest when you walk briskly?')]),
    turn2('general-internist', [q2('g1', 'general-internist', 'Does lying flat make you more short of breath than sitting up?'), q2('g2', 'general-internist', 'Have you noticed new swelling in both ankles by evening?')]),
    turn2('geneticist', [q2('x1', 'geneticist', 'Have you ever had carpal tunnel surgery on both wrists?', { aim: 'rule_in', rare: true, topic: 'carpal tunnel both wrists' })]),
  ];
  // The selector asked for both lying-flat questions and left the rare one out.
  const picked = pickQuestionsV2(turns, [], ['c1', 'g1', 'c2', 'g2'], [], 3);
  const ids = picked.map((q) => q.id);
  assert.ok(ids.includes('x1'), 'the rare rule-in question is kept');
  assert.ok(!(ids.includes('c1') && ids.includes('g1')), 'the lying-flat fact is asked once');
  assert.equal(picked.length, 3);
});

test('v2: a fact already asked is not asked again, except once to settle it', () => {
  const asked = [q2('r1_a_0', 'cardiologist', 'Does lying flat make you more short of breath than sitting up?', { topic: 'breathless lying flat' })];
  const again = q2('n1', 'neurologist', 'Is your breathing harder when you lie flat?', { topic: 'breathless lying flat' });
  const settle = q2('n2', 'neurologist', 'When you lie down flat in bed, do you have to sit up to catch your breath?', { topic: 'breathless lying flat', aim: 'confirm' });
  assert.deepEqual(pickQuestionsV2([turn2('neurologist', [again])], asked, [], [], 5), []);
  assert.deepEqual(pickQuestionsV2([turn2('neurologist', [settle])], asked, [], [], 5).map((q) => q.id), ['n2']);
  // The selector's grouping with an asked question blocks a differently worded repeat too.
  const reworded = q2('n3', 'neurologist', 'Do you need extra pillows at night?');
  assert.deepEqual(pickQuestionsV2([turn2('neurologist', [reworded])], asked, ['n3'], [['asked:1', 'n3']], 5), []);
});

test('v2: three rounds at most, and the third asks only when the panel still needs it', () => {
  assert.equal(roundsFor('v1'), 2);
  assert.equal(roundsFor('v2'), 3);
  assert.equal(questionsFor('v1', 2), 5);
  assert.equal(questionsFor('v2', 1), 7);
  assert.equal(questionsFor('v2', 3), 5);
  const some = [turn2('a', [], true), turn2('b', [], true), turn2('c', [], false)];
  assert.equal(anotherRound(1, some, 'v2'), true);
  assert.equal(anotherRound(2, some, 'v2'), true);
  assert.equal(anotherRound(3, some, 'v2'), false);
  assert.equal(anotherRound(2, some, 'v1'), false);
  assert.equal(closingRoundNeeded(some), false, 'most say they have enough');
  assert.equal(closingRoundNeeded([turn2('a', [], true), turn2('b', [], false), turn2('c', [], false)]), true);
  assert.equal(closingRoundNeeded([turn2('a', [q2('z', 'a', 'Which is right?', { aim: 'confirm' })], true), turn2('b', [], true)]), true, 'a contradiction to settle');
});

test('v2: a selector that lumps a round into one group does not empty the round', () => {
  const turns = [
    turn2('cardiologist', [q2('c1', 'cardiologist', 'Does walking uphill reliably bring on shortness of breath?'), q2('c2', 'cardiologist', 'Does lying flat on your back make your breathing worse?')]),
    turn2('geneticist', [q2('x1', 'geneticist', 'Have you ever had surgery for carpal tunnel syndrome on both wrists?', { aim: 'rule_in', rare: true }), q2('x2', 'geneticist', 'Has anyone in your close family had numbness that slowly spread up from their feet?', { aim: 'rule_in', rare: true })]),
    turn2('hematologist', [q2('h1', 'hematologist', 'Have you noticed bruises around your eyes without an injury?', { aim: 'rule_in', rare: true }), q2('h2', 'hematologist', 'Has your tongue become unusually smooth?')]),
  ];
  // Six different facts called one group: the group is disregarded.
  assert.equal(pickQuestionsV2(turns, [], ['x1'], [['c1', 'c2', 'x1', 'x2', 'h1', 'h2']], 5).length, 5);
  // Believable groups that still leave places empty: the places are filled on the word rule alone.
  assert.equal(pickQuestionsV2(turns, [], ['x1'], [['c1', 'c2', 'x1'], ['x2', 'h1', 'h2']], 5).length, 5);
});

test('the ranking shown early is repaired the way the triage step repairs it', () => {
  const all = ['neurologist', 'rheumatologist', 'cardiologist', 'general-internist', 'geneticist'];
  // Spelling differences are accepted, repeats and unknown names dropped, and missing names added in the standard order.
  assert.deepEqual(repairRanking(['Cardiologist ', 'general internist', 'cardiologist', 'podiatrist', 'GENETICIST'], all), ['cardiologist', 'general-internist', 'geneticist', 'neurologist', 'rheumatologist']);
  // A complete ranking is returned as given.
  assert.deepEqual(repairRanking([...all].reverse(), all), [...all].reverse());
  // No ranking at all gives the standard order.
  assert.deepEqual(repairRanking(undefined, all), all);
  assert.deepEqual(repairRanking('neurologist', all), all);
});
