import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upcomingShutdowns, remindToday, notableModelId, newlyListed } from './model-watch.ts';

const SHUTDOWNS = { 'model-a': '2027-01-14', 'model-b': '2027-06-01' };

test('a model in use is reported from 30 days before its shutdown', () => {
  const inUse = ['model-a', 'model-b', 'model-c'];
  assert.deepEqual(upcomingShutdowns(inUse, SHUTDOWNS, new Date('2026-12-10T13:00:00Z')), []);
  assert.deepEqual(upcomingShutdowns(inUse, SHUTDOWNS, new Date('2026-12-24T13:00:00Z')), [
    { model: 'model-a', date: '2027-01-14', daysLeft: 21 },
  ]);
});

test('a shutdown date that has passed is still reported', () => {
  const [s] = upcomingShutdowns(['model-a'], SHUTDOWNS, new Date('2027-01-16T02:00:00Z'));
  assert.equal(s.daysLeft, -2);
  assert.equal(remindToday(s.daysLeft), true);
});

test('a model that is not in use is not reported', () => {
  assert.deepEqual(upcomingShutdowns(['model-c'], SHUTDOWNS, new Date('2027-01-10T00:00:00Z')), []);
});

test('reminders come weekly, then daily in the last week', () => {
  assert.equal(remindToday(28), true);
  assert.equal(remindToday(21), true);
  assert.equal(remindToday(20), false);
  assert.equal(remindToday(8), false);
  assert.equal(remindToday(7), true);
  assert.equal(remindToday(3), true);
  assert.equal(remindToday(0), true);
});

test('only text models are worth a notice, and OpenAI snapshots are not repeated', () => {
  assert.equal(notableModelId('openai', 'gpt-6.3-astra'), true);
  assert.equal(notableModelId('openai', 'gpt-6.3-astra-2026-10-02'), false);
  assert.equal(notableModelId('openai', 'text-embedding-3-large'), false);
  assert.equal(notableModelId('openai', 'gpt-audio-mini'), false);
  assert.equal(notableModelId('anthropic', 'claude-opus-5-5'), true);
  assert.equal(notableModelId('anthropic', 'claude-opus-4-5-20251101'), true);
});

test('the first run remembers the list and reports nothing', () => {
  assert.deepEqual(newlyListed(['a', 'b'], null), []);
});

test('later runs report only ids not seen before', () => {
  assert.deepEqual(newlyListed(['a', 'b', 'c', 'c'], ['a', 'b']), ['c']);
  assert.deepEqual(newlyListed(['a'], ['a', 'b']), []);
});
