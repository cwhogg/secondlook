/**
 * Reading a specialty's knowledge base at run time.
 *
 * Published items (confirmed twice, see schema.ts) live in the private vector
 * index, one namespace per specialty, with the item itself as metadata. Source
 * text is not in the repository, so this is the only place a deployed
 * specialist can read them from.
 *
 * Two uses, both in lib/agents/specialist-v17.ts:
 *  - before the call, the items that best match the case's medical terms are
 *    put in the specialist's prompt under their source labels;
 *  - during the call, specialty_kb_search finds more.
 *
 * If the index is not configured, or a specialty has no items, every function
 * here returns nothing and the specialist runs as it did before.
 */
import { fetchWithResilience } from '../../llm-retry';
import { generateEmbeddings } from '../embeddings';
import type { PatientCase } from '../../types';
import { ITEM_TYPES, ITEM_TYPE_LABEL, namespaceFor, type ItemType, type PublishedItem } from './schema';

export interface RetrievedItem extends PublishedItem {
  /** Cosine similarity of the best-matching query, 0 to 1. */
  score: number;
}

/**
 * Below this score an item is treated as unrelated to the query. The index
 * reports cosine similarity rescaled to 0-1, so 0.5 means "nothing in common".
 * Measured on the neurology knowledge base, 2026-12-14: a nonsense query tops
 * out at 0.50, an off-specialty medical query at 0.65, and items that are
 * plainly about the query score 0.69 to 0.81. At 0.68 some loosely related
 * items still come through; the specialist is told to ignore what does not fit.
 */
export const MIN_SIMILARITY = 0.68;
/**
 * Room for knowledge-base text in a specialist's prompt, in characters
 * (about 6,000 tokens), and the most items placed there. The specialist can
 * fetch more with specialty_kb_search. Cost of raising it: the prompt is
 * re-sent on every lookup turn, so each extra 1,000 tokens costs about three
 * times that across a typical call.
 */
export const PROMPT_BUDGET_CHARS = 24_000;
export const PROMPT_MAX_ITEMS = 12;
/** Items returned by one specialty_kb_search call. */
export const SEARCH_RESULTS = 6;

export function isSpecialtyKbConfigured(): boolean {
  return !!(process.env.UPSTASH_VECTOR_REST_URL && process.env.UPSTASH_VECTOR_REST_TOKEN) && process.env.SPECIALTY_KB !== 'off';
}

function asItem(meta: any): PublishedItem | null {
  if (!meta || typeof meta.id !== 'string' || typeof meta.title !== 'string' || typeof meta.text !== 'string' || typeof meta.sourceLabel !== 'string') return null;
  if (!ITEM_TYPES.includes(meta.type)) return null;
  return {
    id: meta.id,
    specialty: String(meta.specialty || ''),
    type: meta.type as ItemType,
    title: meta.title,
    appliesTo: Array.isArray(meta.appliesTo) ? meta.appliesTo.map(String) : [],
    text: meta.text,
    sourceLabel: meta.sourceLabel,
    sourceUrl: String(meta.sourceUrl || ''),
    year: Number(meta.year) || 0,
    tier: String(meta.tier || ''),
  };
}

async function queryNamespace(namespace: string, vector: number[], topK: number): Promise<Array<{ score: number; item: PublishedItem }>> {
  const res = await fetchWithResilience(
    `${process.env.UPSTASH_VECTOR_REST_URL}/query/${namespace}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.UPSTASH_VECTOR_REST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ vector, topK, includeMetadata: true }),
    },
    { timeoutMs: 10_000, maxRetries: 1, label: 'specialty-kb' },
  );
  if (!res.ok) throw new Error(`specialty knowledge base query failed: HTTP ${res.status}`);
  const data = await res.json();
  return (data?.result || [])
    .map((r: any) => ({ score: Number(r.score) || 0, item: asItem(r.metadata) }))
    .filter((r: { score: number; item: PublishedItem | null }): r is { score: number; item: PublishedItem } => r.item !== null);
}

/**
 * The items of one specialty that best match any of the queries, best first.
 * A query is a short medical term or phrase. An item matched by several
 * queries ranks a little higher than one matched once at the same similarity.
 */
export async function searchSpecialtyKnowledge(
  specialty: string,
  queries: string[],
  opts: { topK: number; exclude?: Set<string>; perQuery?: number } = { topK: SEARCH_RESULTS },
): Promise<RetrievedItem[]> {
  if (!isSpecialtyKbConfigured() || specialty === 'general-internist') return [];
  const asked = [...new Set(queries.map((q) => q.trim()).filter((q) => q.length >= 3))].slice(0, 40);
  if (asked.length === 0) return [];
  const vectors = await generateEmbeddings(asked);
  const namespace = namespaceFor(specialty);
  const hits = await Promise.all(vectors.map((v) => queryNamespace(namespace, v, opts.perQuery ?? 8)));
  const best = new Map<string, { item: PublishedItem; score: number; hits: number }>();
  for (const list of hits) {
    for (const h of list) {
      if (h.score < MIN_SIMILARITY || opts.exclude?.has(h.item.id)) continue;
      const seen = best.get(h.item.id);
      if (!seen) best.set(h.item.id, { item: h.item, score: h.score, hits: 1 });
      else {
        seen.score = Math.max(seen.score, h.score);
        seen.hits++;
      }
    }
  }
  return [...best.values()]
    .map((b) => ({ ...b.item, score: Math.min(1, b.score + 0.01 * (b.hits - 1)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.topK);
}

/** The case as medical terms: each mapped finding, and all of them together. Never the visitor's own wording. */
export function caseTerms(patientCase: PatientCase): string[] {
  const terms = patientCase.symptoms
    .map((s) => (s.selectedConcept?.name || s.medicalTerm || '').trim())
    .filter((t) => t.length >= 3);
  const unique = [...new Set(terms)];
  return unique.length > 1 ? [...unique, unique.join(', ')] : unique;
}

/** The knowledge-base items to place in a specialist's prompt for this case. */
export async function knowledgeForCase(specialty: string, patientCase: PatientCase): Promise<RetrievedItem[]> {
  const found = await searchSpecialtyKnowledge(specialty, caseTerms(patientCase), { topK: PROMPT_MAX_ITEMS * 2, perQuery: 6 });
  const out: RetrievedItem[] = [];
  let used = 0;
  for (const item of found) {
    const size = item.text.length + item.title.length + item.sourceLabel.length + 80;
    // Always place the three best matches; after that, stop at the budget.
    if (out.length >= 3 && used + size > PROMPT_BUDGET_CHARS) continue;
    out.push(item);
    used += size;
    if (out.length >= PROMPT_MAX_ITEMS) break;
  }
  return out;
}

/** Items as text for the model. `firstNumber` continues the K-numbering across the prompt and later searches. */
export function renderKnowledge(items: PublishedItem[], firstNumber = 1): string {
  return items
    .map(
      (it, i) =>
        `[K${firstNumber + i}] ${it.title} — ${ITEM_TYPE_LABEL[it.type]}\nApplies to: ${it.appliesTo.join('; ')}\nSource: ${it.sourceLabel}\n${it.incomplete ? `${it.incomplete}\n` : ''}${it.text}`,
    )
    .join('\n\n');
}
