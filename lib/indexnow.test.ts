import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingEntries } from './indexnow.ts';

const e = (url: string, day: string) => ({ url, marker: `${url}|${day}` });

test('a page is sent once, and again only when it changes', () => {
  const entries = [e('https://x.test/a', '2026-12-01'), e('https://x.test/b', '2026-12-05')];
  assert.deepEqual(pendingEntries(entries, []).map((x) => x.url), ['https://x.test/a', 'https://x.test/b']);
  assert.deepEqual(pendingEntries(entries, ['https://x.test/a|2026-12-01']).map((x) => x.url), ['https://x.test/b']);
  assert.deepEqual(pendingEntries([e('https://x.test/a', '2026-12-09')], ['https://x.test/a|2026-12-01']).map((x) => x.url), ['https://x.test/a']);
  assert.deepEqual(pendingEntries(entries, entries.map((x) => x.marker)), []);
});
