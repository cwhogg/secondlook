// Which automated readers fetch which pages. An AI assistant fetching a page
// while it answers someone's question is the nearest thing we have to seeing
// what assistants read before they recommend (or do not recommend) the site.
// The name is whatever the requester says it is: nothing here verifies it.
// Pure functions, no I/O: see ai-agents.test.ts.

export type AgentKind =
  /** Fetches a page because a person asked the assistant something just now. */
  | 'assistant'
  /** Builds the index an AI search product answers from. */
  | 'ai-search'
  /** Collects pages for model training. */
  | 'ai-training'
  /** A classic search engine. Bing's index also feeds some assistants. */
  | 'search-engine';

export interface AiAgent {
  name: string;
  kind: AgentKind;
}

// Order matters: the first match wins, so "ChatGPT-User" is tested before "GPTBot" and so on.
const AGENTS: Array<AiAgent & { match: RegExp }> = [
  { name: 'ChatGPT-User', kind: 'assistant', match: /ChatGPT-User/i },
  { name: 'Claude-User', kind: 'assistant', match: /Claude-User/i },
  { name: 'Perplexity-User', kind: 'assistant', match: /Perplexity-User/i },
  { name: 'MistralAI-User', kind: 'assistant', match: /MistralAI-User/i },
  { name: 'Meta-ExternalFetcher', kind: 'assistant', match: /meta-externalfetcher/i },
  { name: 'DuckAssistBot', kind: 'assistant', match: /DuckAssistBot/i },
  { name: 'OAI-SearchBot', kind: 'ai-search', match: /OAI-SearchBot/i },
  { name: 'Claude-SearchBot', kind: 'ai-search', match: /Claude-SearchBot/i },
  { name: 'PerplexityBot', kind: 'ai-search', match: /PerplexityBot/i },
  { name: 'YouBot', kind: 'ai-search', match: /YouBot/i },
  { name: 'GPTBot', kind: 'ai-training', match: /GPTBot/i },
  { name: 'ClaudeBot', kind: 'ai-training', match: /ClaudeBot|anthropic-ai/i },
  { name: 'Meta-ExternalAgent', kind: 'ai-training', match: /meta-externalagent/i },
  { name: 'Applebot-Extended', kind: 'ai-training', match: /Applebot-Extended/i },
  { name: 'Amazonbot', kind: 'ai-training', match: /Amazonbot/i },
  { name: 'Bytespider', kind: 'ai-training', match: /Bytespider/i },
  { name: 'CCBot', kind: 'ai-training', match: /CCBot/i },
  { name: 'cohere-ai', kind: 'ai-training', match: /cohere-ai/i },
  { name: 'bingbot', kind: 'search-engine', match: /bingbot/i },
  { name: 'Googlebot', kind: 'search-engine', match: /Googlebot/i },
  { name: 'Applebot', kind: 'search-engine', match: /Applebot/i },
  { name: 'DuckDuckBot', kind: 'search-engine', match: /DuckDuckBot/i },
];

const KIND_BY_NAME = new Map(AGENTS.map((a) => [a.name, a.kind]));

/** The automated reader a User-Agent header names, or null for everything else (people included). */
export function aiAgentOf(userAgent: string | null | undefined): AiAgent | null {
  if (!userAgent) return null;
  const hit = AGENTS.find((a) => a.match.test(userAgent));
  return hit ? { name: hit.name, kind: hit.kind } : null;
}

/** The page as it is counted: no trailing slash, capped in length. */
export function countedPath(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return (path || '/').slice(0, 160);
}

export const fetchField = (agent: string, pathname: string) => `${agent}|${countedPath(pathname)}`;

export interface AiFetchSummary {
  /** First and last day covered, YYYY-MM-DD. */
  from: string | null;
  to: string | null;
  agents: Array<{ name: string; kind: AgentKind; fetches: number; lastDay: string }>;
  pages: Array<{ path: string; assistant: number; aiSearch: number; aiTraining: number; searchEngine: number; total: number }>;
}

/** Roll daily counters ({ "2026-12-11": { "ChatGPT-User|/faq": 3 } }) up into the two admin tables. */
export function summarizeAiFetches(daily: Record<string, Record<string, number> | null | undefined>): AiFetchSummary {
  const days = Object.keys(daily).filter((d) => daily[d] && Object.keys(daily[d]!).length > 0).sort();
  const agents = new Map<string, { name: string; kind: AgentKind; fetches: number; lastDay: string }>();
  const pages = new Map<string, AiFetchSummary['pages'][number]>();
  for (const day of days) {
    for (const [field, raw] of Object.entries(daily[day]!)) {
      const cut = field.indexOf('|');
      const count = Number(raw) || 0;
      if (cut < 1 || count <= 0) continue;
      const name = field.slice(0, cut);
      const path = field.slice(cut + 1);
      const kind = KIND_BY_NAME.get(name);
      if (!kind) continue;
      const agent = agents.get(name) || { name, kind, fetches: 0, lastDay: day };
      agent.fetches += count;
      if (day > agent.lastDay) agent.lastDay = day;
      agents.set(name, agent);
      const page = pages.get(path) || { path, assistant: 0, aiSearch: 0, aiTraining: 0, searchEngine: 0, total: 0 };
      if (kind === 'assistant') page.assistant += count;
      else if (kind === 'ai-search') page.aiSearch += count;
      else if (kind === 'ai-training') page.aiTraining += count;
      else page.searchEngine += count;
      page.total += count;
      pages.set(path, page);
    }
  }
  return {
    from: days[0] || null,
    to: days[days.length - 1] || null,
    agents: [...agents.values()].sort((a, b) => b.fetches - a.fetches),
    // What assistants read for a live question first, then AI search indexes, then everything.
    pages: [...pages.values()].sort((a, b) => b.assistant - a.assistant || b.aiSearch - a.aiSearch || b.total - a.total),
  };
}
