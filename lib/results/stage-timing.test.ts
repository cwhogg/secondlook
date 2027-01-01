import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overrunning, percentDone, secondsLeft, timeLeftLabel } from './stage-timing.ts';

test('the whole analysis is estimated at close to the measured median', () => {
  const total = secondsLeft('start', 0);
  assert.ok(total > 320 && total < 360, `total ${total}`);
  assert.equal(timeLeftLabel('start', 0), 'About 6 minutes left');
});

test('the estimate falls as stages pass and as time passes within a stage', () => {
  assert.ok(secondsLeft('specialists', 0) > secondsLeft('specialists', 60));
  assert.ok(secondsLeft('specialists', 60) > secondsLeft('checking', 0));
  assert.ok(secondsLeft('checking', 0) > secondsLeft('double-check', 0));
  assert.ok(secondsLeft('double-check', 0) > secondsLeft('report', 0));
  assert.equal(secondsLeft('done', 0), 0);
});

test('a stage that runs long does not count down to nothing', () => {
  assert.equal(secondsLeft('specialists', 500), secondsLeft('specialists', 400));
  assert.ok(secondsLeft('specialists', 500) > secondsLeft('combining', 0));
});

test('the label is in whole minutes and says so when a stage overruns', () => {
  assert.equal(timeLeftLabel('checking', 0), 'About 3 minutes left');
  assert.equal(timeLeftLabel('applying', 0), 'About 1 minute left');
  assert.equal(timeLeftLabel('report', 5), 'Less than a minute left');
  assert.equal(overrunning('specialists', 150), false);
  assert.equal(overrunning('specialists', 210), true);
  assert.equal(timeLeftLabel('specialists', 210), 'Taking a little longer than usual');
  assert.equal(timeLeftLabel('done', 0), 'Done');
});

test('the bar only moves forward', () => {
  const points: [Parameters<typeof percentDone>[0], number][] = [['start', 0], ['triage', 0], ['specialists', 0], ['specialists', 100], ['combining', 0], ['checking', 30], ['ranking', 0], ['double-check', 40], ['applying', 0], ['wording', 0], ['report', 0], ['report', 14]];
  const values = points.map(([m, s]) => percentDone(m, s));
  for (let i = 1; i < values.length; i++) assert.ok(values[i] >= values[i - 1], `${values}`);
  assert.ok(values[0] >= 2 && values.at(-1)! <= 99);
});
