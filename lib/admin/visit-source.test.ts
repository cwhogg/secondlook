import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanVisitSource, sessionSource, sourceGroup, sourceLabel } from './visit-source.ts';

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

test('a visit record gives the same label, from its own field names', () => {
  const record = {
    referrer: 'https://www.bing.com/search?q=x',
    utmParams: undefined,
    events: [{ type: 'session-start', path: '/blog/a-post' }, { type: 'step-view', path: '/step-1' }],
  };
  assert.equal(sourceLabel(sessionSource(record, 'www.secondlookdx.com')), 'bing.com · landed on /blog/a-post');
  assert.equal(sourceLabel(sessionSource({ landing: '/faq', events: [{ type: 'session-start', path: '/' }] })), 'Direct · landed on /faq');
  assert.equal(sourceLabel(sessionSource({})), 'Direct');
});

test('visits are grouped by site, whatever the campaign, page or mobile address', () => {
  assert.equal(sourceGroup({ referrer: 'https://m.facebook.com/', landing: '/blog/a' }), 'facebook.com');
  assert.equal(sourceGroup({ utm: { utm_source: 'chatgpt.com', utm_medium: 'referral' } }), 'chatgpt.com');
  assert.equal(sourceGroup({}), 'Direct');
  assert.equal(sourceGroup(undefined), 'Not recorded');
});
