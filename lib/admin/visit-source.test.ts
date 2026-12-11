import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanVisitSource, sourceLabel } from './visit-source.ts';

test('nothing sent is "not recorded", an empty object is "direct"', () => {
  assert.equal(cleanVisitSource(undefined), undefined);
  assert.equal(cleanVisitSource('google'), undefined);
  assert.equal(sourceLabel(undefined), null);
  assert.deepEqual(cleanVisitSource({}), {});
  assert.equal(sourceLabel({}), 'Direct');
});

test('a referring page loses its query string', () => {
  const source = cleanVisitSource({ referrer: 'https://www.google.com/search?q=some+symptoms' });
  assert.deepEqual(source, { referrer: 'https://www.google.com/search' });
  assert.equal(sourceLabel(source), 'google.com');
});

test('our own pages are not a source', () => {
  assert.deepEqual(cleanVisitSource({ referrer: 'https://www.secondlookdx.com/step-1' }, 'secondlookdx.com'), {});
  assert.deepEqual(cleanVisitSource({ referrer: 'https://secondlookdx.com/' }, 'www.secondlookdx.com'), {});
});

test('campaign tags lead the label, with the campaign and first page after', () => {
  const source = cleanVisitSource({
    referrer: 'https://t.co/abc',
    utm: { utm_source: 'twitter', utm_medium: 'social', utm_campaign: 'some-post', other: 'x' },
    landing: '/blog/some-post?utm_source=twitter',
  });
  assert.deepEqual(source, {
    referrer: 'https://t.co/abc',
    utm: { utm_source: 'twitter', utm_medium: 'social', utm_campaign: 'some-post' },
    landing: '/blog/some-post',
  });
  assert.equal(sourceLabel(source), 'twitter / social · some-post · landed on /blog/some-post');
});

test('a direct visit to a blog post still names the post', () => {
  assert.equal(sourceLabel({ landing: '/blog/a-post' }), 'Direct · landed on /blog/a-post');
  assert.equal(sourceLabel({ landing: '/' }), 'Direct');
});

test('junk is dropped, not stored', () => {
  assert.deepEqual(cleanVisitSource({ referrer: 'javascript:alert(1)', utm: { utm_source: 5, 'utm_<x>': 'y' }, landing: 'http://elsewhere' }), {});
});
