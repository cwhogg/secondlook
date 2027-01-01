import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STARTERS, storyAfterStarter } from './hero-story.ts';

const A = STARTERS[0].text;
const B = STARTERS[1].text;

test('a starter fills an empty box and replaces another starter', () => {
  assert.equal(storyAfterStarter('', A), A);
  assert.equal(storyAfterStarter('   \n', A), A);
  assert.equal(storyAfterStarter(A, B), B);
  assert.equal(storyAfterStarter(A.trim(), B), B);
});

test('a starter never replaces what the visitor wrote', () => {
  const own = 'My hands go numb every morning.';
  assert.equal(storyAfterStarter(own, A), own);
  assert.equal(storyAfterStarter(`${A}last spring`, B), `${A}last spring`);
});
