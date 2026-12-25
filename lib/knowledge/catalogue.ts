/**
 * Finding a disease profile by something other than its name: an OMIM number, a
 * causative gene, or the name of a subtype listed under a group profile.
 *
 * The data comes from scripts/kb-catalogue-links.mjs, which copies identification
 * data (names, numbers, genes, subtypes) from the Mondo catalogue onto the profiles.
 * Nothing here reads or changes clinical content.
 *
 * Every function takes the profile list, so it can be tested without the database.
 */
import type { DiseaseProfile, DiseaseSubtype } from '../types/knowledge-base';

const squash = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const digits = (s: string | undefined) => (s ? s.replace(/\D/g, '') : '');

// Words that say nothing about which condition is meant: "autosomal dominant" is shared by thousands of names.
const STOP = new Set([
  'syndrome', 'disease', 'disorder', 'the', 'and', 'with', 'due', 'type', 'related', 'associated', 'form', 'deficiency',
  'autosomal', 'dominant', 'recessive', 'linked', 'familial', 'congenital', 'hereditary', 'isolated', 'syndromic',
  'spectrum', 'phenotype', 'severe', 'mild', 'early', 'late', 'onset', 'adult', 'infantile', 'juvenile', 'neonatal',
  'variant', 'variants', 'mutation', 'mutations', 'gene', 'like', 'atypical', 'possible', 'features',
]);
const contentWords = (s: string) =>
  new Set(s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)));

const ROMAN: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };
const LOOSE_STOP = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'in', 'with', 'without', 'type', 'syndrome', 'disease', 'disorder', 'condition']);
/**
 * A name without its brackets, filler words and punctuation, with Roman numerals as digits.
 * The same rule as normalizeDiagnosis in lib/grading/deterministic-match.ts, which the pipeline
 * uses when it rewrites an answer to its catalogue name ("Chromosome 1p36 Deletion", "Kabuki").
 * Keeping the two alike is what lets a rewritten name still find its profile.
 */
export function looseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\b(viii|vii|iii|ii|iv|vi|ix|v|i|x)\b/g, (m) => ROMAN[m] || m)
    .replace(/-/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter((w) => w && !LOOSE_STOP.has(w))
    .join(' ');
}

export interface SubtypeHit {
  /** The group profile the subtype is listed under (the most specific one that lists it). */
  parent: DiseaseProfile;
  subtype: DiseaseSubtype;
}

interface Index {
  byLooseName: Map<string, { named: DiseaseProfile[]; alsoCalled: DiseaseProfile[] }>;
  byOmim: Map<string, DiseaseProfile>;
  byGene: Map<string, DiseaseProfile[]>;
  subtypes: Map<string, SubtypeHit>; // squashed subtype name, or its OMIM number
  subtypesByGene: Map<string, SubtypeHit[]>;
}

const cache = new WeakMap<DiseaseProfile[], Index>();

function indexOf(db: DiseaseProfile[]): Index {
  const hit = cache.get(db);
  if (hit) return hit;
  const index: Index = { byLooseName: new Map(), byOmim: new Map(), byGene: new Map(), subtypes: new Map(), subtypesByGene: new Map() };
  for (const d of db) {
    [d.name, ...d.aliases].forEach((n, i) => {
      const key = looseName(n);
      if (key.replace(/\s/g, '').length < 4) return;
      const entry = index.byLooseName.get(key) || { named: [], alsoCalled: [] };
      const list = i === 0 ? entry.named : entry.alsoCalled;
      if (!list.includes(d)) list.push(d);
      index.byLooseName.set(key, entry);
    });
    for (const o of [d.omimId, ...(d.omimIds || [])]) {
      const n = digits(o);
      if (n && !index.byOmim.has(n)) index.byOmim.set(n, d);
    }
    for (const g of d.genes || []) {
      const list = index.byGene.get(g);
      if (list) list.push(d);
      else index.byGene.set(g, [d]);
    }
  }
  // A subtype can sit under several group profiles (a group and the wider group above it).
  // Keep the one with the shortest list: the most specific.
  const smaller = (a: SubtypeHit | undefined, b: SubtypeHit) => !a || (b.parent.subtypes?.length || 0) < (a.parent.subtypes?.length || 0);
  for (const parent of db) {
    for (const subtype of parent.subtypes || []) {
      if (subtype.profileId) continue; // it has a profile of its own, found by name
      const h = { parent, subtype };
      for (const key of [squash(subtype.name), digits(subtype.omimId)]) {
        if (key && smaller(index.subtypes.get(key), h)) index.subtypes.set(key, h);
      }
    }
  }
  for (const h of new Set(index.subtypes.values())) {
    for (const g of h.subtype.genes || []) {
      const list = index.subtypesByGene.get(g);
      if (list) list.push(h);
      else index.subtypesByGene.set(g, [h]);
    }
  }
  cache.set(db, index);
  return index;
}

/**
 * The profile whose name, or failing that whose alias, is the label once brackets and filler words are
 * set aside: "Sotos (NSD1-related cerebral gigantism)" is Sotos syndrome. Only when one profile fits.
 */
export function findDiseaseByLooseName(db: DiseaseProfile[], label: string): DiseaseProfile | null {
  const entry = indexOf(db).byLooseName.get(looseName(label));
  if (!entry) return null;
  if (entry.named.length) return entry.named.length === 1 ? entry.named[0] : null;
  return entry.alsoCalled.length === 1 ? entry.alsoCalled[0] : null;
}

/** "OMIM:610031", "MIM 610031", "#610031" or a bare six-digit number. */
export function findDiseaseByOmim(db: DiseaseProfile[], text: string): DiseaseProfile | null {
  const m = text.match(/(?:^|\D)(\d{6})(?:\D|$)/);
  return m ? indexOf(db).byOmim.get(m[1]) || null : null;
}

/**
 * Gene symbols written in a label, as far as the profiles know them. A symbol is
 * taken only in capitals and with at least three characters, so that "AR" for
 * "autosomal recessive" or the "Cat" of cat eye syndrome is never read as a gene.
 */
export function genesNamedIn(db: DiseaseProfile[], label: string): string[] {
  const { byGene, subtypesByGene } = indexOf(db);
  const out = new Set<string>();
  // Not part of a longer word or a hyphenated compound: the ATR of "ATR-X" is not the gene ATR.
  for (const m of label.matchAll(/(?<![A-Za-z0-9-])[A-Z][A-Z0-9]{2,}(?![A-Za-z0-9]|-[A-Z0-9]\b)/g)) {
    if (byGene.has(m[0]) || subtypesByGene.has(m[0])) out.add(m[0]);
  }
  return [...out];
}

/** Every profile a gene causes, single-gene profiles first. */
export function findDiseasesByGene(db: DiseaseProfile[], gene: string): DiseaseProfile[] {
  const list = indexOf(db).byGene.get(gene.trim().toUpperCase()) || indexOf(db).byGene.get(gene.trim()) || [];
  return [...list].sort((a, b) => (a.genes?.length || 0) - (b.genes?.length || 0));
}

/** Subtypes without a profile of their own that a gene causes, with the group profile each is listed under. */
export function findSubtypesByGene(db: DiseaseProfile[], gene: string): SubtypeHit[] {
  return indexOf(db).subtypesByGene.get(gene.trim().toUpperCase()) || indexOf(db).subtypesByGene.get(gene.trim()) || [];
}

/**
 * The profile a gene-named label means, e.g. "TUBB2B-related tubulinopathy".
 *
 * Deliberately narrow, because a wrong match scores an answer against the wrong
 * criteria, and one gene often causes several unrelated conditions. It answers only when:
 *  - the label names exactly one gene, and nothing in it negates or lists alternatives
 *    ("non-", "negative", "independent", "or", "including", "such as", " / ", "e.g.");
 *  - that gene has a profile of its own (a profile caused by that one gene);
 *  - the label and that profile's names share words that mean something (two, or one when
 *    the profiles know no other condition for the gene), so that a label about one of the
 *    gene's conditions is not matched to another of them; and
 *  - if the gene has several such profiles, one shares more words than any other.
 * A label that is nothing but the gene ("PTPN11-related disorder") is not matched: the gene's
 * best-known condition often has several genes and so is not the profile the gene has to itself.
 */
export function findDiseaseByGeneLabel(db: DiseaseProfile[], label: string): DiseaseProfile | null {
  if (/\b(non|not|negative|unrelated|independent|excluded?|without|unlikely|or|vs|versus|includ(es|ing)|such as)\b|\s\/\s|e\.g\./i.test(label)) return null;
  const genes = genesNamedIn(db, label);
  if (genes.length !== 1) return null;
  const own = (indexOf(db).byGene.get(genes[0]) || []).filter((d) => d.genes?.length === 1);
  if (own.length === 0) return null;
  const asked = contentWords(label);
  asked.delete(genes[0].toLowerCase());
  const scored = own
    .map((d) => {
      const theirs = contentWords([d.name, ...d.aliases].join(' '));
      let shared = 0;
      for (const w of asked) if (theirs.has(w)) shared++;
      return { d, shared };
    })
    .sort((a, b) => b.shared - a.shared);
  // One shared word is enough only when this is the one condition the profiles know for the gene. A gene that
  // also sits in other profiles or subtypes has several conditions, and one shared word is then often just the
  // protein's name ("filamin C cardiomyopathy" against a filamin C myopathy profile).
  const { byGene, subtypesByGene } = indexOf(db);
  const conditions = (byGene.get(genes[0]) || []).length + (subtypesByGene.get(genes[0]) || []).length;
  if (scored[0].shared < (conditions === 1 ? 1 : 2)) return null;
  return scored.length === 1 || scored[0].shared > scored[1].shared ? scored[0].d : null;
}

/** Whether a group profile lists another profile among its subtypes. */
export function listsAsSubtype(group: DiseaseProfile, other: DiseaseProfile): boolean {
  return (group.subtypes || []).some((s) => s.profileId === other.id);
}

/** A subtype that has no profile of its own, by name or OMIM number, with the group profile that lists it. */
export function findSubtype(db: DiseaseProfile[], text: string): SubtypeHit | null {
  const { subtypes } = indexOf(db);
  const byName = subtypes.get(squash(text));
  if (byName) return byName;
  const m = text.match(/(?:^|\D)(\d{6})(?:\D|$)/);
  return m ? subtypes.get(m[1]) || null : null;
}

/** One line per subtype, for a prompt: name, gene, OMIM number. */
export function describeSubtype(s: DiseaseSubtype): string {
  const facts = [s.genes?.length ? `gene ${s.genes.join(', ')}` : '', s.omimId ? `OMIM ${s.omimId}` : ''].filter(Boolean).join('; ');
  return facts ? `${s.name} (${facts})` : s.name;
}
