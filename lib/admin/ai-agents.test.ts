import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiAgentOf, countedPath, fetchField, summarizeAiFetches } from './ai-agents.ts';

test('an assistant fetching for a live question is told apart from the same company\'s crawlers', () => {
  assert.deepEqual(aiAgentOf('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot'), { name: 'ChatGPT-User', kind: 'assistant' });
  assert.deepEqual(aiAgentOf('Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)'), { name: 'OAI-SearchBot', kind: 'ai-search' });
  assert.deepEqual(aiAgentOf('Mozilla/5.0 (compatible; GPTBot/1.1; +https://openai.com/gptbot)'), { name: 'GPTBot', kind: 'ai-training' });
  assert.equal(aiAgentOf('Mozilla/5.0 (compatible; Claude-User/1.0; +Claude-User@anthropic.com)')?.kind, 'assistant');
  assert.equal(aiAgentOf('Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)')?.kind, 'ai-training');
  assert.equal(aiAgentOf('Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)')?.name, 'Perplexity-User');
  assert.equal(aiAgentOf('Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)')?.name, 'PerplexityBot');
  assert.equal(aiAgentOf('Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)')?.kind, 'search-engine');
});

test('people and unknown programs are not counted', () => {
  assert.equal(aiAgentOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'), null);
  assert.equal(aiAgentOf('curl/8.4.0'), null);
  assert.equal(aiAgentOf(null), null);
});

test('a page is counted under one spelling', () => {
  assert.equal(countedPath('/faq/'), '/faq');
  assert.equal(countedPath('/'), '/');
  assert.equal(fetchField('ChatGPT-User', '/blog/a-post/'), 'ChatGPT-User|/blog/a-post');
});

test('daily counters roll up by reader and by page, assistant fetches first', () => {
  const s = summarizeAiFetches({
    '2026-12-10': { 'GPTBot|/blog/a': 5, 'ChatGPT-User|/faq': 1, 'bingbot|/': 2 },
    '2026-12-11': { 'ChatGPT-User|/faq': 2, 'ChatGPT-User|/': 1, 'OAI-SearchBot|/blog/a': 1, 'Unknown|/x': 9, 'broken': 4 },
    '2026-12-12': null,
  });
  assert.equal(s.from, '2026-12-10');
  assert.equal(s.to, '2026-12-11');
  assert.deepEqual(s.agents.map((a) => [a.name, a.fetches, a.lastDay]), [
    ['GPTBot', 5, '2026-12-10'],
    ['ChatGPT-User', 4, '2026-12-11'],
    ['bingbot', 2, '2026-12-10'],
    ['OAI-SearchBot', 1, '2026-12-11'],
  ]);
  assert.deepEqual(s.pages.map((p) => p.path), ['/faq', '/', '/blog/a']);
  assert.deepEqual(s.pages[2], { path: '/blog/a', assistant: 0, aiSearch: 1, aiTraining: 5, searchEngine: 0, total: 6 });
});
