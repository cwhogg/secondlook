/**
 * Lookups a specialist may make during its call (lib/agents/base-agent.ts,
 * callWithToolLoop). The general internist gets none: it stays the
 * un-anchored counterweight (owner's decision, 2026-12-13).
 *
 *   kb_lookup_disease    the full profile of one named disease        (local)
 *   kb_search_diseases   profiles matching a list of clinical features (local profiles; the features are
 *                        embedded by OpenAI and matched in the vector index, as triage already does)
 *   specialty_kb_search  this specialty's sourced knowledge base       (see lib/knowledge/specialty/)
 *   literature_lookup    PubMed, GeneReviews, MedlinePlus, ClinVar, LitVar2 (outside; guarded, see lookup-guard.ts)
 *
 * Why the first two: a specialist is told it may propose conditions beyond
 * the ten profiles it is shown, but until now had no way to read their
 * criteria or to search the other ~9,000 profiles.
 */
import type { AgentTool } from './base-agent';
import type { SpecialistType } from './types';
import type { MappedSymptom, PatientCase } from '../types';
import type { DiseaseProfile } from '../types/knowledge-base';
import { findDiseaseByName, getDiseaseById, loadDiseaseDatabase } from '../knowledge';
import { describeSubtype, findDiseaseByOmim, findDiseasesByGene, findSubtype, findSubtypesByGene, genesNamedIn } from '../knowledge/catalogue';
import { findMatchingDiseases } from '../knowledge/retrieval';
import { SEARCH_RESULTS as KB_SEARCH_RESULTS, isSpecialtyKbConfigured, renderKnowledge, searchSpecialtyKnowledge } from '../knowledge/specialty';
import type { PublishedItem } from '../knowledge/specialty/schema';
import { runLookups } from '../assistant/sources';
import type { SourceKind } from '../types/assistant';
import { outgoingQueryProblem, visitorTexts } from './lookup-guard';

/**
 * How many profiles one feature search returns. Each line is about 60 tokens,
 * so 15 costs under 1,000 tokens; the specialist reads any of them in full
 * with kb_lookup_disease.
 */
const SEARCH_RESULTS = 15;

/**
 * How many alternative names a profile shows. The catalogue's names come after the profile's
 * own, so a short limit would hide exactly the names a specialist is likely to have used
 * (the OMIM name, the gene-based name). Twenty names cost about 150 tokens.
 */
const NAMES_SHOWN = 20;

const pct = (f: number) => `${Math.round((f <= 1 ? f * 100 : f))}%`;

/** A disease profile in full, as text for the model. */
export function renderFullProfile(d: DiseaseProfile): string {
  const tier = (label: string, list: DiseaseProfile['symptoms']['common']) =>
    list.length ? `${label}:\n${list.map((s) => `  - ${s.symptomName} (${pct(s.frequency)})${s.notes ? ` — ${s.notes}` : ''}`).join('\n')}` : '';
  const criteria = d.diagnosticCriteria.criteria
    .map((c) => `  - [${c.category}${c.requiredForDiagnosis ? ', REQUIRED' : ''}] ${c.description}`)
    .join('\n');
  const differentials = d.differentialDiagnoses
    .map((x) => {
      const other = getDiseaseById(x.diseaseId);
      return `  - ${other?.name || x.diseaseId}: ${x.distinguishingFeatures.join('; ')}`;
    })
    .join('\n');
  const findings = (['laboratory', 'imaging', 'genetic', 'other'] as const)
    .filter((k) => d.keyFindings?.[k]?.length)
    .map((k) => `  ${k}: ${d.keyFindings[k].join('; ')}`)
    .join('\n');
  return [
    `### ${d.name} (${d.id})`,
    d.aliases?.length ? `Also called: ${d.aliases.slice(0, NAMES_SHOWN).join('; ')}` : '',
    [omimNumbers(d).length && `OMIM ${omimNumbers(d).join(', ')}`, d.orphanetId && `Orphanet ${d.orphanetId}`].filter(Boolean).join(' · '),
    d.genes?.length ? `Causative gene${d.genes.length > 1 ? 's' : ''}: ${d.genes.join(', ')}` : '',
    d.subtypes?.length
      ? `Subtypes the catalogue lists under this condition (${d.subtypes.length}; * has its own profile):\n${d.subtypes.map((s) => `  - ${describeSubtype(s)}${s.profileId ? ' *' : ''}`).join('\n')}`
      : '',
    `Prevalence: ${d.prevalence.estimate} (${d.prevalence.classification})`,
    `Onset: age ${d.demographics.typicalOnsetAge.min}-${d.demographics.typicalOnsetAge.max}; sex: ${d.demographics.sexPredilection}`,
    `Systems: ${d.systemsAffected.join(', ')}`,
    `Diagnostic criteria${d.diagnosticCriteria.formalCriteriaName ? ` (${d.diagnosticCriteria.formalCriteriaName})` : ''}:\n${criteria || '  (none recorded)'}`,
    d.diagnosticCriteria.minimumForDiagnosis ? `Minimum for diagnosis: ${d.diagnosticCriteria.minimumForDiagnosis}` : '',
    d.diagnosticCriteria.notes ? `Criteria notes: ${d.diagnosticCriteria.notes}` : '',
    tier('Pathognomonic features', d.symptoms.pathognomonic),
    tier('Common features', d.symptoms.common),
    tier('Occasional features', d.symptoms.occasional),
    tier('Rare features', d.symptoms.rare),
    findings ? `Key findings:\n${findings}` : '',
    differentials ? `Conditions to tell it from:\n${differentials}` : '',
    d.redFlags?.length ? `Red flags: ${d.redFlags.join('; ')}` : '',
    `Profile quality: ${d.confidenceInData} (profiles are compiled from Orphanet and other references; none is clinician-reviewed)`,
  ]
    .filter(Boolean)
    .join('\n');
}

const omimNumbers = (d: DiseaseProfile) => [...new Set([d.omimId, ...(d.omimIds || [])].filter(Boolean).map((o) => String(o).replace(/\D/g, '')))];

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);

/** Profile names that share the most words with a name that has no exact profile. */
function nearbyNames(name: string, n = 6): string[] {
  const asked = new Set(words(name));
  if (asked.size === 0) return [];
  return loadDiseaseDatabase()
    .map((d) => ({ name: d.name, hits: words([d.name, ...d.aliases].join(' ')).filter((w) => asked.has(w)).length }))
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.name.length - b.name.length)
    .slice(0, n)
    .map((x) => x.name);
}

function asSymptom(feature: string): MappedSymptom {
  return {
    originalPhrase: feature,
    medicalTerm: feature,
    umlsConcepts: [],
    selectedConcept: null,
    confidence: 1,
    confirmed: true,
    mappingError: false,
    feedbackStatus: 'none',
  };
}

export function kbLookupDiseaseTool(): AgentTool {
  return {
    name: 'kb_lookup_disease',
    description:
      'Read the full knowledge-base profile of one disease: its names and OMIM numbers, causative genes, the subtypes listed under it, diagnostic criteria, every recorded feature with its frequency, key laboratory, imaging and genetic findings, the conditions it must be told from, and red flags. Find it by disease name (any of its names), by OMIM number, or by a gene symbol on its own, which returns the conditions that gene causes. Use it for any condition you are considering that is not among the profiles you were shown.',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Disease name, e.g. "Fabry disease"; or an OMIM number, e.g. "301500"; or a gene symbol, e.g. "GLA". One per call.' } },
      required: ['name'],
    },
    run: async (args) => {
      const name = String(args?.name || '').trim().slice(0, 160);
      if (!name) return { text: 'Give a disease name.', results: 0, query: '' };
      const db = loadDiseaseDatabase();
      // A subtype that has no profile of its own: say so, and give the group's profile.
      const subtype = findSubtype(db, name);
      if (subtype) {
        return {
          text: `"${subtype.subtype.name}" has no profile of its own. The catalogue lists it under ${subtype.parent.name}: ${describeSubtype(subtype.subtype)}. The profile below is the group's: its features and criteria describe the group, not this subtype.\n\n${renderFullProfile(subtype.parent)}`,
          results: 1,
          query: name,
        };
      }
      const d = findDiseaseByName(name) || findDiseaseByOmim(db, name);
      if (d) return { text: renderFullProfile(d), results: 1, query: name };
      // A gene symbol, on its own or inside a name no profile answers to ("TUBB2B-related tubulinopathy"):
      // the conditions that gene causes. Which of them is meant is left to the specialist.
      const genes = genesNamedIn(db, /^[A-Za-z][A-Za-z0-9]{1,11}$/.test(name) ? name.toUpperCase() : name);
      if (genes.length === 1) {
        const gene = genes[0];
        const caused = findDiseasesByGene(db, gene);
        const unprofiled = findSubtypesByGene(db, gene);
        const lines = [
          ...caused.map((c) => `  - ${c.name}${(c.genes?.length || 0) > 1 ? ` (one of ${c.genes!.length} genes)` : ''}`),
          ...unprofiled.map((u) => `  - ${describeSubtype(u.subtype)}: no profile of its own; listed under ${u.parent.name}`),
        ];
        if (name.toUpperCase() === gene && caused.length === 1 && unprofiled.length === 0) return { text: renderFullProfile(caused[0]), results: 1, query: name };
        return {
          text: `${name.toUpperCase() === gene ? '' : `No profile under "${name}". `}Conditions the knowledge base links to ${gene}:\n${lines.join('\n')}\nRead any of them in full with kb_lookup_disease. A gene can cause conditions that are not listed here.`,
          results: lines.length,
          query: name,
        };
      }
      const near = nearbyNames(name);
      return {
        text: `No profile under "${name}". ${near.length ? `Profiles with similar names: ${near.join('; ')}.` : 'No similarly named profile.'} A missing profile says nothing about how likely the condition is.`,
        results: 0,
        query: name,
      };
    },
  };
}

export function kbSearchDiseasesTool(patientCase: PatientCase): AgentTool {
  return {
    name: 'kb_search_diseases',
    description: `Search all profiled rare diseases for those that match a set of clinical features. Returns up to ${SEARCH_RESULTS} names with what matched; read any of them in full with kb_lookup_disease. Use it to find candidates beyond the profiles you were shown, for example with the subset of features your specialty weighs most, or with a feature the leading candidates do not explain.`,
    parameters: {
      type: 'object',
      properties: {
        features: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: 12,
          description: 'Clinical features as short medical terms, e.g. ["angiokeratoma", "hypohidrosis", "proteinuria"].',
        },
      },
      required: ['features'],
    },
    run: async (args) => {
      const features: string[] = (Array.isArray(args?.features) ? args.features : [])
        .map((f: any) => String(f || '').trim().slice(0, 120))
        .filter(Boolean)
        .slice(0, 12);
      const query = features.join('; ');
      if (features.length === 0) return { text: 'Give at least one clinical feature.', results: 0, query };
      const matches = await findMatchingDiseases(features.map(asSymptom), patientCase.demographics, { maxResults: SEARCH_RESULTS });
      if (matches.length === 0) return { text: 'No profile matched those features.', results: 0, query };
      const lines = matches.map((m, i) => {
        const matched = [...new Set(m.matchedSymptoms.map((s) => s.diseaseSymptom.symptomName))].slice(0, 6).join(', ');
        const hallmark = m.disease.symptoms.pathognomonic.slice(0, 3).map((s) => s.symptomName).join(', ');
        return `${i + 1}. ${m.disease.name} — match ${Math.round(m.matchScore * 100)}%${matched ? `; matched: ${matched}` : ''}${hallmark ? `; hallmark features: ${hallmark}` : ''}`;
      });
      return {
        text: `Profiles matching [${query}], best first. The match score reflects feature overlap, not probability.\n${lines.join('\n')}`,
        results: matches.length,
        query,
      };
    },
  };
}

/**
 * The knowledge-base items one specialist has been given in this call, in the
 * order they were numbered ([K1], [K2], …): first those placed in the prompt,
 * then those returned by searches.
 */
export interface KnowledgeState {
  items: Array<PublishedItem & { via: 'prompt' | 'search' }>;
}

export function specialtyKbSearchTool(specialty: SpecialistType, state: KnowledgeState): AgentTool {
  return {
    name: 'specialty_kb_search',
    description: `Search your specialty's sourced knowledge base: diagnostic and classification criteria, differential pathways for presenting problems, questionnaires and clinical scores with their items and scoring, and test references with their pitfalls. Every item was taken from a published source and checked against it twice, and names that source. Returns up to ${KB_SEARCH_RESULTS} items not already shown to you.`,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'A condition, presenting problem, questionnaire or test, as a short medical phrase, e.g. "autoimmune encephalitis diagnostic criteria" or "small fibre neuropathy questionnaire".' },
      },
      required: ['query'],
    },
    run: async (args) => {
      const query = String(args?.query || '').trim().slice(0, 160);
      if (!query) return { text: 'Give a search phrase.', results: 0, query };
      const hits = await searchSpecialtyKnowledge(specialty, [query], { topK: KB_SEARCH_RESULTS, exclude: new Set(state.items.map((i) => i.id)) });
      // Searches issued in the same turn run side by side, so check again for items another search has just added.
      const found = hits.filter((h) => !state.items.some((i) => i.id === h.id));
      if (found.length === 0) return { text: `Nothing in the knowledge base matches "${query}" beyond what you have already been shown. The knowledge base is not complete: an absent item says nothing about a condition.`, results: 0, query };
      const first = state.items.length + 1;
      state.items.push(...found.map((f) => ({ ...f, via: 'search' as const })));
      return { text: renderKnowledge(found, first), results: found.length, query };
    },
  };
}

/** Outside sources a specialist may search. Drug labels and trial listings are left out: they do not bear on a differential. */
const LITERATURE_SOURCES: Record<string, { kind: SourceKind; what: string }> = {
  pubmed: { kind: 'pubmed', what: 'PubMed, with guidelines, GeneReviews chapters and reviews read first' },
  medlineplus: { kind: 'medlineplus', what: 'MedlinePlus Genetics and MedlinePlus condition pages' },
  clinvar: { kind: 'clinvar', what: "ClinVar's classification of a named gene variant" },
  litvar: { kind: 'litvar', what: 'LitVar2: papers that mention a named gene variant' },
};
/** Longest a specialist waits for one outside lookup. */
const LITERATURE_TIMEOUT_MS = 40_000;
/** Text returned per source, in characters, and sources per lookup. An abstract is about 1,500-2,500 characters. */
const LITERATURE_CHARS = 3_000;
const LITERATURE_ITEMS = 4;

// Results by source and search term, shared by the specialists of a run and by later runs on the same server.
const literatureCache = new Map<string, { at: number; text: string; results: number }>();
const CACHE_MS = 60 * 60 * 1000;
const CACHE_MAX = 500;

export function literatureLookupTool(patientCase: PatientCase): AgentTool {
  const visitor = visitorTexts(patientCase);
  return {
    name: 'literature_lookup',
    description: `Search published sources outside the knowledge base: ${Object.entries(LITERATURE_SOURCES).map(([k, v]) => `"${k}" (${v.what})`).join('; ')}. The query must be medical terms only, at most 12 words: a condition, gene, variant, finding or test. Never the patient's own wording, age or dates: such a query is refused and not sent.`,
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', enum: Object.keys(LITERATURE_SOURCES) },
        query: { type: 'string', description: 'Medical search terms, e.g. "GLA c.644A>G" or "cerebrotendinous xanthomatosis diagnosis".' },
      },
      required: ['source', 'query'],
    },
    run: async (args) => {
      const source = LITERATURE_SOURCES[String(args?.source || 'pubmed')] ? String(args?.source || 'pubmed') : 'pubmed';
      const query = String(args?.query || '').replace(/\s+/g, ' ').trim();
      const label = `${source}: ${query.slice(0, 160)}`;
      const problem = outgoingQueryProblem(query, visitor);
      if (problem) {
        return { text: `Not sent: the query ${problem}. Search with medical terms only (a condition, gene, variant, finding or test).`, results: 0, query: label, rejected: problem };
      }
      const key = `${source}|${query.toLowerCase()}`;
      const cached = literatureCache.get(key);
      if (cached && Date.now() - cached.at < CACHE_MS) return { text: cached.text, results: cached.results, query: label };
      const { sources, log } = await Promise.race([
        runLookups([{ kind: LITERATURE_SOURCES[source].kind, query }]),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no answer from ${source} within ${LITERATURE_TIMEOUT_MS / 1000}s`)), LITERATURE_TIMEOUT_MS)),
      ]);
      if (log[0]?.error) throw new Error(log[0].error);
      const items = sources.slice(0, LITERATURE_ITEMS);
      const text = items.length
        ? items.map((it) => `• ${it.title} — ${it.sourceName}${it.date ? `, ${it.date}` : ''}${it.url ? ` (${it.url})` : ''}\n${it.text.slice(0, LITERATURE_CHARS)}`).join('\n\n')
        : `Nothing found in ${source} for "${query}". That says nothing about the condition itself.`;
      if (literatureCache.size >= CACHE_MAX) literatureCache.delete(literatureCache.keys().next().value as string);
      literatureCache.set(key, { at: Date.now(), text, results: items.length });
      return { text, results: items.length, query: label };
    },
  };
}

/** SPECIALIST_LITERATURE=off removes outside lookups and keeps the rest. */
export const literatureEnabled = () => process.env.SPECIALIST_LITERATURE !== 'off';

/** The tools one specialist gets. The general internist gets none. */
export function specialistTools(specialty: SpecialistType, patientCase: PatientCase, knowledge: KnowledgeState): AgentTool[] {
  if (specialty === 'general-internist') return [];
  return [
    kbLookupDiseaseTool(),
    kbSearchDiseasesTool(patientCase),
    ...(isSpecialtyKbConfigured() ? [specialtyKbSearchTool(specialty, knowledge)] : []),
    ...(literatureEnabled() ? [literatureLookupTool(patientCase)] : []),
  ];
}
