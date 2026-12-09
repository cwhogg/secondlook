import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrubBreadcrumb, scrubEvent } from './sentry-scrub.ts';

test('log lines are dropped from the trail', () => {
  assert.equal(scrubBreadcrumb({ category: 'console', message: 'patient said…' }), null);
});

test('a lookup address loses its search terms', () => {
  const crumb = scrubBreadcrumb({
    category: 'http',
    data: { url: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?term=some+variant&api_key=k', 'http.query': '?term=some+variant&api_key=k' },
  });
  assert.equal(crumb?.data?.url, 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi');
  assert.equal('http.query' in (crumb?.data || {}), false);
});

test('a page move loses the search part of both addresses', () => {
  const crumb = scrubBreadcrumb({ category: 'navigation', data: { from: '/assistant?run=req_1', to: '/results/analysis#top' } });
  assert.deepEqual(crumb?.data, { from: '/assistant', to: '/results/analysis' });
});

test('a report keeps the route and browser type, and nothing else about the request', () => {
  const event = scrubEvent({
    type: undefined,
    server_name: 'host-1',
    request: {
      url: 'https://example.test/api/thing?q=term',
      method: 'POST',
      query_string: 'q=term',
      data: { narrative: 'text' },
      cookies: { sl_session: 'abc' },
      headers: { cookie: 'sl_session=abc', 'x-admin-password': 'pw', 'user-agent': 'Browser/1' },
    },
  });
  assert.deepEqual(event.request, { url: 'https://example.test/api/thing', method: 'POST', headers: { 'User-Agent': 'Browser/1' } });
  assert.equal('server_name' in event, false);
});

test('a report with no request passes through', () => {
  const event = scrubEvent({ type: undefined, message: 'x' });
  assert.equal(event.message, 'x');
});
