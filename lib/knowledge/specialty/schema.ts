/**
 * Specialty knowledge bases: sourced reference items for each specialist
 * (docs/specialist-knowledge-plan.md, section 5.3).
 *
 * An item is a set of statements taken from ONE fetched source. Every
 * statement carries the verbatim passage of the source that supports it.
 * Nothing is written from model memory.
 *
 * An item reaches a specialist only with status "confirmed-twice": its
 * source and each statement were confirmed by two independent passes
 * (scripts/specialty-kb/). The general internist has no knowledge base.
 *
 * Item files hold copied source text (the quotes), so they live under data/,
 * which git ignores, and in the private vector index. Source lists with
 * names and identifiers only are committed under docs/specialist-knowledge/.
 */
import { z } from 'zod';
import { SPECIALIST_TYPES } from '../../agents/types';

/** Disease information is not an item type: it is the existing disease profiles, reached with kb_lookup_disease and kb_search_diseases. */
export const ITEM_TYPES = ['criteria', 'pathway', 'instrument', 'test'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const ITEM_TYPE_LABEL: Record<ItemType, string> = {
  criteria: 'Guideline or diagnostic criteria',
  pathway: 'Differential pathway',
  instrument: 'Questionnaire or clinical score',
  test: 'Test reference',
};

export const STATEMENT_ROLES = [
  'criterion', // one criterion or required feature
  'threshold', // a cut-off, count or rule for meeting the criteria
  'branch', // one branch of a differential, with what separates it
  'item', // one item of a questionnaire or score
  'scoring', // how items are scored or summed
  'interpretation', // what a result or score suggests diagnostically
  'pitfall', // when a normal or abnormal result misleads
  'general',
] as const;

export const ITEM_STATUSES = ['unconfirmed', 'confirmed-once', 'confirmed-twice', 'rejected', 'held'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const EVIDENCE_TIERS = ['genereviews', 'guideline', 'systematic-review', 'review', 'trial', 'study', 'case-report'] as const;

export const KnowledgeSourceSchema = z.object({
  /** "pmid:31385462" */
  id: z.string().min(6),
  pmid: z.string().regex(/^\d+$/),
  pmcid: z.string().regex(/^PMC\d+$/).optional(),
  doi: z.string().optional(),
  title: z.string().min(5),
  journal: z.string(),
  year: z.number().int().min(1950).max(2100),
  pubTypes: z.array(z.string()),
  tier: z.enum(EVIDENCE_TIERS),
  /** The society or group that issued it, as named in the source text. Empty when the text names none. */
  issuingBody: z.string().optional(),
  url: z.string().url(),
  /** The licence statement found with the text, or "not stated". Recorded for later review. */
  licence: z.string(),
  /** What was read: the whole article, or only its abstract. */
  textKind: z.enum(['full-text', 'abstract']),
  fetchedAt: z.string(),
});
export type KnowledgeSource = z.infer<typeof KnowledgeSourceSchema>;

export const KnowledgeStatementSchema = z.object({
  role: z.enum(STATEMENT_ROLES),
  /** One self-contained statement, in plain clinical English. */
  text: z.string().min(15).max(700),
  /** The passage of the source that supports it, copied word for word. */
  quote: z.string().min(15).max(900),
});
export type KnowledgeStatement = z.infer<typeof KnowledgeStatementSchema>;

export const ConfirmationSchema = z.object({
  pass: z.union([z.literal(1), z.literal(2)]),
  at: z.string(),
  /** The model that read the statements against the source. */
  reviewer: z.string(),
  /** Where this pass fetched the source text from. */
  fetchedFrom: z.string(),
  sourceIsReal: z.boolean(),
  sourceIsCurrent: z.boolean(),
  /** Why, when either of the two above is false or was flagged. */
  note: z.string().optional(),
  statementsIn: z.number().int(),
  statementsSupported: z.number().int(),
});
export type Confirmation = z.infer<typeof ConfirmationSchema>;

export const KnowledgeItemSchema = z.object({
  id: z.string().min(8),
  specialty: z.enum(SPECIALIST_TYPES as unknown as [string, ...string[]]),
  type: z.enum(ITEM_TYPES),
  title: z.string().min(8).max(200),
  /** Conditions or presenting problems this item is about. */
  appliesTo: z.array(z.string().min(2)).min(1).max(12),
  statements: z.array(KnowledgeStatementSchema).min(1).max(40),
  source: KnowledgeSourceSchema,
  /** How the item was made. */
  madeBy: z.object({ model: z.string(), at: z.string(), lead: z.string() }),
  status: z.enum(ITEM_STATUSES),
  confirmations: z.array(ConfirmationSchema),
  /**
   * Statements taken from the source that are not in `statements`, because the code check or a
   * reviewer rejected them. An item with any is not the source's full set.
   */
  omitted: z.object({ total: z.number().int().min(1), byRole: z.record(z.string(), z.number().int()) }).optional(),
});
export type KnowledgeItem = z.infer<typeof KnowledgeItemSchema>;

/** What a specialist is shown, and what the vector index stores as metadata. No quotes. */
export interface PublishedItem {
  id: string;
  specialty: string;
  type: ItemType;
  title: string;
  appliesTo: string[];
  /** The statements, one per line, each prefixed with its role. */
  text: string;
  /** Set when statements from the source were left out in review, so the specialist does not read the item as complete. */
  incomplete?: string;
  /** "Aringer M et al., Arthritis Rheumatol 2019 (EULAR/ACR) · PMID 31385462 · guideline" */
  sourceLabel: string;
  sourceUrl: string;
  year: number;
  tier: string;
}

/** The only items a specialist may be given. The build refuses everything else. */
export function isPublishable(item: KnowledgeItem): boolean {
  return (
    item.status === 'confirmed-twice' &&
    item.statements.length > 0 &&
    item.confirmations.some((c) => c.pass === 1 && c.sourceIsReal && c.sourceIsCurrent) &&
    item.confirmations.some((c) => c.pass === 2 && c.sourceIsReal && c.sourceIsCurrent)
  );
}

export function sourceLabel(s: KnowledgeSource): string {
  const body = s.issuingBody ? ` (${s.issuingBody})` : '';
  return `${s.title.replace(/\.$/, '')} — ${s.journal} ${s.year}${body} · PMID ${s.pmid} · ${s.tier}${s.textKind === 'abstract' ? ' · abstract only' : ''}`;
}

/** What a specialist is told about an item that lost statements in review. */
export function incompleteNote(omitted: { total: number; byRole: Record<string, number> }): string {
  const roles = Object.entries(omitted.byRole)
    .sort((x, y) => y[1] - x[1])
    .map(([role, n]) => `${n} ${role}`)
    .join(', ');
  return `Left out in review: ${omitted.total} statement${omitted.total === 1 ? '' : 's'} taken from this source (${roles}). This entry is not the source's full set.`;
}

export function toPublished(item: KnowledgeItem): PublishedItem {
  if (!isPublishable(item)) throw new Error(`Item ${item.id} is not confirmed twice and cannot be published`);
  return {
    id: item.id,
    specialty: item.specialty,
    type: item.type,
    title: item.title,
    appliesTo: item.appliesTo,
    text: item.statements.map((s) => `- [${s.role}] ${s.text}`).join('\n'),
    ...(item.omitted ? { incomplete: incompleteNote(item.omitted) } : {}),
    sourceLabel: sourceLabel(item.source),
    sourceUrl: item.source.url,
    year: item.source.year,
    tier: item.source.tier,
  };
}

/** The vector index namespace that holds one specialty's published items. */
export const namespaceFor = (specialty: string) => `skb-${specialty}`;
