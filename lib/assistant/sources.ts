/**
 * Lookups the assistant may make for a question. Each sends only a short
 * medical search term (a gene and variant, a condition, a drug) — never the
 * visitor's narrative — and returns results with their source, link and date.
 *
 *   ClinVar, PubMed   NCBI E-utilities   https://www.ncbi.nlm.nih.gov/books/NBK25501/
 *   GeneReviews       through PubMed (book chapters), same E-utilities
 *   LitVar2           NCBI               https://www.ncbi.nlm.nih.gov/research/litvar2/  (papers that mention a variant)
 *   iCite             NIH                https://icite.od.nih.gov/api  (citation standing; receives PubMed ids only)
 *   MedlinePlus       NLM                https://medlineplus.gov/about/developers/  (plain-language condition pages)
 *   ClinicalTrials    API v2             https://clinicaltrials.gov/data-api/api
 *   FDA drug labels   openFDA            https://open.fda.gov/apis/drug/label/
 *   Knowledge base    local disease profiles
 *
 * PubMed results are not taken in plain relevance order: guidelines,
 * GeneReviews chapters and reviews come first, then well-cited and recent
 * papers (pubmed-rank.ts).
 */
import { fetchWithResilience } from '../llm-retry';
import { findDiseaseByName } from '../knowledge';
import type { LookupLog, SourceItem, SourceKind } from '../types/assistant';
import { distinctIngredients } from './drug-names';
import { TIER_DESCRIPTION, TIER_LABEL, pickTop, tierOf, type PubmedCandidate, type RankOptions } from './pubmed-rank';

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
// NCBI allows 3 requests a second without a key and 10 with one (free). Set NCBI_API_KEY to raise it.
const TOOL = `tool=secondlook&${process.env.NCBI_API_KEY ? `api_key=${encodeURIComponent(process.env.NCBI_API_KEY)}&` : ''}`;
// Long enough for a whole structured abstract or GeneReviews summary. Results, harms and conclusions
// come last, so a shorter limit cuts off exactly the part a statement most needs.
const MAX_TEXT = 6000;

// NCBI allows 3 requests a second without a key and 10 with one, across
// everything this server sends. Every call to NCBI (E-utilities and LitVar2)
// takes a turn here, with some room to spare.
const EUTILS_GAP_MS = process.env.NCBI_API_KEY ? 125 : 400;
let nextEutilsAt = 0;
async function eutilsTurn(): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextEutilsAt);
  nextEutilsAt = at + EUTILS_GAP_MS;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

export interface LookupRequest {
  kind: SourceKind;
  /** A short search term: gene + variant, condition name, or drug name. */
  query: string;
}

async function getJson(url: string, label: string): Promise<any> {
  const res = await fetchWithResilience(url, { method: 'GET' }, { timeoutMs: 12_000, maxRetries: 1, label });
  if (!res.ok) throw new Error(`${label} ${res.status}`);
  return res.json();
}
async function getText(url: string, label: string): Promise<string> {
  const res = await fetchWithResilience(url, { method: 'GET' }, { timeoutMs: 12_000, maxRetries: 1, label });
  if (!res.ok) throw new Error(`${label} ${res.status}`);
  return res.text();
}
/** One NCBI call in its turn; a "too many requests" answer is retried once after a pause. */
async function ncbi<T>(call: () => Promise<T>): Promise<T> {
  await eutilsTurn();
  try {
    return await call();
  } catch (err: any) {
    if (!/ 429$/.test(err?.message || '')) throw err;
    await new Promise((r) => setTimeout(r, 1500));
    await eutilsTurn();
    return call();
  }
}
const eJson = (path: string, label: string) => ncbi(() => getJson(`${EUTILS}/${path}`, label));
const eText = (path: string, label: string) => ncbi(() => getText(`${EUTILS}/${path}`, label));
const clip = (s: string, n = MAX_TEXT) => (s.length > n ? `${s.slice(0, n)}…` : s);
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
const strip = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/\s+/g, ' ')
    .trim();
const GENERIC_WORDS = new Set(['disease', 'diseases', 'syndrome', 'syndromes', 'disorder', 'disorders', 'deficiency', 'type', 'overview', 'related', 'with', 'and', 'the']);
/** The words of a name that carry its meaning (4+ letters, not "disease", "syndrome"…). */
const keyWords = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !GENERIC_WORDS.has(w));

type Found = Omit<SourceItem, 'id'>;

async function clinvar(query: string): Promise<Found[]> {
  const search = await eJson(`esearch.fcgi?${TOOL}db=clinvar&retmode=json&retmax=3&term=${encodeURIComponent(query)}`, 'clinvar');
  const ids: string[] = search?.esearchresult?.idlist || [];
  if (ids.length === 0) return [];
  const summary = await eJson(`esummary.fcgi?${TOOL}db=clinvar&retmode=json&id=${ids.join(',')}`, 'clinvar');
  return ids
    .map((id) => summary?.result?.[id])
    .filter(Boolean)
    .map((r: any) => {
      const g = r.germline_classification || {};
      const conditions = (g.trait_set || []).map((t: any) => t.trait_name).filter(Boolean).join('; ');
      return {
        kind: 'clinvar' as const,
        sourceName: 'ClinVar',
        title: r.title || r.accession,
        url: r.accession ? `https://www.ncbi.nlm.nih.gov/clinvar/variation/${r.uid}/` : undefined,
        date: g.last_evaluated ? String(g.last_evaluated).slice(0, 10).replace(/\//g, '-') : undefined,
        text: clip(
          [
            `Variant: ${r.title} (${r.accession}).`,
            `Germline classification: ${g.description || 'not provided'}.`,
            `Review status: ${g.review_status || 'not provided'}.`,
            conditions ? `Conditions listed: ${conditions}.` : '',
            r.protein_change ? `Protein change: ${r.protein_change}.` : '',
            'ClinVar classifies whether a variant causes disease. It does not record how severe the disease is in a given person.',
          ]
            .filter(Boolean)
            .join(' '),
        ),
      };
    });
}

// Guidelines, consensus statements, systematic reviews, reviews and GeneReviews chapters.
const PREFERRED_TYPES =
  '(GeneReviews[Book] OR guideline[pt] OR practice guideline[pt] OR consensus development conference[pt] OR systematic review[pt] OR meta-analysis[pt] OR review[pt])';

const pubmedIds = async (term: string, retmax: number): Promise<string[]> =>
  (await eJson(`esearch.fcgi?${TOOL}db=pubmed&retmode=json&retmax=${retmax}&sort=relevance&term=${encodeURIComponent(term)}`, 'pubmed'))
    ?.esearchresult?.idlist || [];

/** NIH iCite percentile for each PubMed id. A failure only means papers are ranked without it. */
async function citationStanding(ids: string[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  try {
    const data = await getJson(`https://icite.od.nih.gov/api/pubs?pmids=${ids.join(',')}&fl=pmid,nih_percentile`, 'icite');
    for (const d of data?.data || []) out.set(String(d.pmid), typeof d.nih_percentile === 'number' ? d.nih_percentile : null);
  } catch {
    /* rank without citation standing */
  }
  return out;
}

/**
 * Turn PubMed ids into source items: read their summaries, rank them
 * (pubmed-rank.ts), and fetch abstracts for the best `take`.
 * `ranks` says where each id sat in the searches; `note` is put in front of
 * each item's text (used for papers found through LitVar2).
 */
async function pubmedItems(
  ids: string[],
  ranks: { preferred?: string[]; general?: string[] },
  take: number,
  note?: string,
  rank: RankOptions = {},
): Promise<Found[]> {
  const unique = [...new Set(ids)].slice(0, 60);
  if (unique.length === 0) return [];
  const [summary, standing] = await Promise.all([
    eJson(`esummary.fcgi?${TOOL}db=pubmed&retmode=json&id=${unique.join(',')}`, 'pubmed'),
    citationStanding(unique),
  ]);
  const position = (list: string[] | undefined, id: string) => {
    const i = list ? list.indexOf(id) : -1;
    return i < 0 ? undefined : i;
  };
  const candidates: PubmedCandidate[] = unique
    // A retired GeneReviews chapter is kept on the shelf "for historical reference only".
    .filter((id) => summary?.result?.[id] && !/retired chapter/i.test(summary.result[id].title || ''))
    .map((id) => {
      const r = summary.result[id];
      const year = Number(String(r.pubdate || '').slice(0, 4));
      return {
        pmid: id,
        pubTypes: r.pubtype || [],
        bookTitle: r.booktitle || undefined,
        year: Number.isFinite(year) && year > 1900 ? year : undefined,
        nihPercentile: standing.has(id) ? standing.get(id) : null,
        relevanceRank: position(ranks.general, id),
        preferredRank: position(ranks.preferred, id),
      };
    });
  const top = pickTop(candidates, take, new Date().getFullYear(), rank);
  if (top.length === 0) return [];

  const xml = await eText(`efetch.fcgi?${TOOL}db=pubmed&rettype=abstract&retmode=xml&id=${top.map((c) => c.pmid).join(',')}`, 'pubmed');
  // One <PubmedArticle> (or <PubmedBookArticle> for a GeneReviews chapter) per id.
  const abstracts = new Map<string, { text: string; revised?: string }>();
  for (const article of xml.split(/<PubmedArticle>|<PubmedBookArticle>/).slice(1)) {
    const pmid = article.match(/<PMID[^>]*>(\d+)<\/PMID>/)?.[1];
    const parts = [...article.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map((m) => {
      const label = m[1].match(/Label="([^"]+)"/)?.[1];
      return `${label ? `${label}: ` : ''}${strip(m[2])}`;
    });
    const rev = article.match(/<DateRevised>\s*<Year>(\d{4})<\/Year>\s*<Month>(\d{1,2})<\/Month>/);
    if (pmid && parts.length) abstracts.set(pmid, { text: parts.join(' '), revised: rev ? `${rev[1]}-${rev[2].padStart(2, '0')}` : undefined });
  }
  return top
    .filter((c) => abstracts.get(c.pmid))
    .map((c) => {
      const r = summary.result[c.pmid];
      const tier = tierOf(c);
      const abstract = abstracts.get(c.pmid)!;
      const isGeneReviews = tier === 'genereviews';
      const cited = c.nihPercentile == null ? '' : c.nihPercentile >= 80 ? ' Citation standing: highly cited for its field and year.' : c.nihPercentile >= 50 ? ' Citation standing: cited more than most papers of its field and year.' : '';
      return {
        kind: 'pubmed' as const,
        sourceName: isGeneReviews ? 'GeneReviews' : `PubMed · ${TIER_LABEL[tier]}`,
        title: `${strip(r.title || '').replace(/\.$/, '')} ${isGeneReviews ? '(GeneReviews, University of Washington)' : r.source ? `(${r.source})` : ''}`.trim(),
        url: isGeneReviews && r.availablefromurl ? String(r.availablefromurl).replace(/^http:/, 'https:') : `https://pubmed.ncbi.nlm.nih.gov/${c.pmid}/`,
        date: isGeneReviews ? (abstract.revised ? `revised ${abstract.revised}` : undefined) : r.pubdate,
        text: clip(
          `${note ? `${note} ` : ''}Source type: ${TIER_DESCRIPTION[tier]}.${cited} Abstract: ${abstract.text}`,
        ),
      };
    });
}

async function pubmed(query: string): Promise<Found[]> {
  // Three searches: the kinds of article to trust first, GeneReviews chapters, and a plain one.
  let preferred = await pubmedIds(`(${query}) AND ${PREFERRED_TYPES}`, 10);
  const chapters = await pubmedIds(`(${query}) AND GeneReviews[Book]`, 3);
  let general = await pubmedIds(query, 6);
  // PubMed requires every word to match, so a long search term often finds
  // nothing. If so, try again with its first four words, then its first three.
  const words = query.split(/\s+/).filter(Boolean);
  for (const n of [4, 3]) {
    if (preferred.length + general.length > 0 || words.length <= n || /[\[\]()"]/.test(query)) break;
    const shorter = words.slice(0, n).join(' ');
    preferred = await pubmedIds(`(${shorter}) AND ${PREFERRED_TYPES}`, 10);
    general = await pubmedIds(shorter, 6);
  }
  const items = await pubmedItems([...chapters, ...preferred, ...general], { preferred: [...new Set([...chapters, ...preferred])], general }, 5);
  // A GeneReviews chapter is kept only when it is about the thing asked (its
  // title shares a meaningful word with the search), not when it merely mentions it.
  const asked = new Set(keyWords(query));
  return items.filter((it) => it.sourceName !== 'GeneReviews' || keyWords(it.title.replace(/\(GeneReviews.*$/, '')).some((w) => asked.has(w))).slice(0, 4);
}

const LITVAR = 'https://www.ncbi.nlm.nih.gov/research/litvar2-api';

/** Papers that mention one specific gene variant, found by NCBI's LitVar2 text-mining rather than by keywords. */
async function litvar(query: string): Promise<Found[]> {
  const term = query.replace(/\[[^\]]*\]/g, ' ').replace(/\bAND\b/g, ' ').replace(/\s+/g, ' ').trim();
  const hits = await ncbi(() => getJson(`${LITVAR}/variant/autocomplete/?query=${encodeURIComponent(term)}`, 'litvar'));
  const v = (Array.isArray(hits) ? hits : []).find((h: any) => h?._id && h?.rsid);
  if (!v) return [];
  const pubs = await ncbi(() => getJson(`${LITVAR}/variant/get/${encodeURIComponent(v._id)}/publications`, 'litvar'));
  const pmids: string[] = (pubs?.pmids || []).map(String);
  const genes: string[] = v.gene || [];
  const gene = genes.find((g) => new RegExp(`\\b${g}\\b`, 'i').test(term)) || genes[0] || '';
  const name = `${gene} ${v.name || v.hgvs || ''}`.trim();
  const significance = (v.data_clinical_significance || []).join(', ');
  const record: Found = {
    kind: 'litvar',
    sourceName: 'LitVar2 (NCBI)',
    title: `${name} (${v.rsid})`,
    url: `https://www.ncbi.nlm.nih.gov/research/litvar2/docsum?variant=${encodeURIComponent(v._id)}&query=${encodeURIComponent(v.rsid)}`,
    text: clip(
      [
        `LitVar2 matches this variant to ${v.rsid} in ${gene || 'an unnamed gene'}.`,
        `It lists ${pmids.length} published papers that mention the variant.`,
        significance ? `Clinical significance labels recorded for it: ${significance}.` : '',
        'LitVar2 finds papers by reading their text. A paper that mentions a variant has not necessarily studied what that variant does, and the count says nothing about how severe the condition is.',
      ]
        .filter(Boolean)
        .join(' '),
    ),
  };
  // LitVar2's list is unordered and includes large sequencing surveys that only list the
  // variant in a table. Ask PubMed which of the papers name the variant in their title or
  // abstract, then which name the gene, and read the six strongest of those. Age is not held
  // against them: the paper that first described the people with a variant is often old and
  // still the best account of it. If this part fails, the variant record alone is returned.
  const some = pmids.slice(0, 60);
  try {
    const among = `(${some.map((id) => `${id}[uid]`).join(' OR ')})`;
    const short = String(v.name || v.hgvs || '').replace(/^p\./, ''); // e.g. N215S
    const m = short.match(/^([A-Z])(\d+)([A-Z*])$/);
    const long = m && AMINO[m[1]] && (AMINO[m[3]] || m[3] === '*') ? `${AMINO[m[1]]}${m[2]}${AMINO[m[3]] || 'Ter'}` : ''; // e.g. Asn215Ser
    const names = [short, long].filter(Boolean).map((n) => `${n}[tiab]`);
    const namesVariant = some.length && names.length ? await pubmedIds(`(${names.join(' OR ')}) AND ${among}`, 15) : [];
    const namesGene = some.length && gene ? await pubmedIds(`${gene}[tiab] AND ${among}`, 15) : [];
    const onTopic = [...new Set([...namesVariant, ...namesGene])];
    const papers = await pubmedItems(onTopic.length >= 3 ? onTopic : some, { general: onTopic }, 6, `Listed by LitVar2 as a paper that mentions ${name} (${v.rsid}).`, { ignoreAge: true });
    return [record, ...papers];
  } catch {
    return [record];
  }
}

const AMINO: Record<string, string> = {
  A: 'Ala', R: 'Arg', N: 'Asn', D: 'Asp', C: 'Cys', Q: 'Gln', E: 'Glu', G: 'Gly', H: 'His', I: 'Ile',
  L: 'Leu', K: 'Lys', M: 'Met', F: 'Phe', P: 'Pro', S: 'Ser', T: 'Thr', W: 'Trp', Y: 'Tyr', V: 'Val',
};

const slug = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** A plain-language description from the U.S. National Library of Medicine: MedlinePlus Genetics first, then MedlinePlus health topics. */
async function medlineplus(query: string): Promise<Found[]> {
  const base = slug(query);
  const withoutQualifier = base.replace(/^(hereditary|familial|primary|classic|idiopathic|generalized|systemic|early-onset|late-onset)-/, '');
  for (const s of [...new Set([base, withoutQualifier])].filter(Boolean)) {
    let d: any;
    try {
      d = await getJson(`https://medlineplus.gov/download/genetics/condition/${s}.json`, 'medlineplus');
    } catch (err: any) {
      if (/ 404$/.test(err?.message || '')) continue;
      throw err;
    }
    const description = (d?.['text-list'] || []).map((t: any) => strip(unescape(t?.text?.html || ''))).filter(Boolean).join(' ');
    if (!description) continue;
    const genes = (d['related-gene-list'] || []).map((g: any) => g?.['related-gene']?.['gene-symbol']).filter(Boolean).join(', ');
    const inheritance = (d['inheritance-pattern-list'] || []).map((p: any) => p?.['inheritance-pattern']?.memo).filter(Boolean).join(', ');
    return [
      {
        kind: 'medlineplus',
        sourceName: 'MedlinePlus Genetics',
        title: `${d.name} (U.S. National Library of Medicine)`,
        url: d.ghr_page,
        date: d.reviewed ? `reviewed ${d.reviewed}` : undefined,
        text: clip(
          [
            'Source type: plain-language description of a genetic condition, written for the public by the U.S. National Library of Medicine.',
            description,
            genes ? `Related genes: ${genes}.` : '',
            inheritance ? `Inheritance: ${inheritance}.` : '',
          ]
            .filter(Boolean)
            .join(' '),
          4000,
        ),
      },
    ];
  }
  // Not a MedlinePlus Genetics page: use a MedlinePlus health topic, but only one whose title is
  // the condition asked about or a broader name for it ("Amyloidosis" for "transthyretin
  // amyloidosis"), never a neighbouring topic ("Knee Replacement" for "knee osteoarthritis").
  const xml = await getText(`https://wsearch.nlm.nih.gov/ws/query?db=healthTopics&retmax=3&term=${encodeURIComponent(query.replace(/"/g, ''))}`, 'medlineplus');
  const asked = new Set(keyWords(query));
  for (const doc of xml.matchAll(/<document rank="\d+" url="([^"]+)">([\s\S]*?)<\/document>/g)) {
    const field = (name: string) => [...doc[2].matchAll(new RegExp(`<content name="${name}">([\\s\\S]*?)</content>`, 'g'))].map((m) => strip(unescape(m[1])));
    const title = field('title')[0] || '';
    const summary = field('FullSummary')[0] || '';
    const titleWords = keyWords(title);
    if (!summary || titleWords.length === 0 || !titleWords.every((w) => asked.has(w))) continue;
    return [
      {
        kind: 'medlineplus',
        sourceName: 'MedlinePlus',
        title: `${title} (U.S. National Library of Medicine)`,
        url: doc[1],
        text: clip(`Source type: plain-language health topic page, written for the public by the U.S. National Library of Medicine. ${summary}`, 4000),
      },
    ];
  }
  return [];
}

async function clinicalTrials(query: string): Promise<Found[]> {
  const data = await getJson(
    `https://clinicaltrials.gov/api/v2/studies?format=json&pageSize=4&filter.overallStatus=RECRUITING&query.cond=${encodeURIComponent(query)}`,
    'clinicaltrials',
  );
  return (data?.studies || []).map((s: any) => {
    const p = s.protocolSection || {};
    const id = p.identificationModule?.nctId;
    const interventions = (p.armsInterventionsModule?.interventions || []).map((i: any) => i.name).filter(Boolean).join('; ');
    const phases = (p.designModule?.phases || []).join(', ');
    return {
      kind: 'clinicaltrials' as const,
      sourceName: 'ClinicalTrials.gov',
      title: `${p.identificationModule?.briefTitle || id} (${id})`,
      url: id ? `https://clinicaltrials.gov/study/${id}` : undefined,
      date: p.statusModule?.lastUpdatePostDateStruct?.date,
      text: clip(
        [
          `Status: ${p.statusModule?.overallStatus || 'not stated'}.`,
          phases ? `Phase: ${phases}.` : '',
          interventions ? `Interventions: ${interventions}.` : '',
          p.conditionsModule?.conditions?.length ? `Conditions: ${p.conditionsModule.conditions.join('; ')}.` : '',
          p.descriptionModule?.briefSummary ? `Summary: ${strip(p.descriptionModule.briefSummary)}` : '',
        ]
          .filter(Boolean)
          .join(' '),
      ),
    };
  });
}

/** How many different drugs' labels one lookup reads. */
const MAX_DRUGS = 6;

async function fdaLabels(query: string): Promise<Found[]> {
  const q = query.replace(/"/g, '');
  const search = `indications_and_usage:"${q}" OR openfda.generic_name:"${q}" OR openfda.brand_name:"${q}"`;
  const labelUrl = (extra: string) => `https://api.fda.gov/drug/label.json?${extra}&search=`;
  const none = (err: any) => / 404$/.test(err?.message || ''); // openFDA answers 404 for "no matches"

  // Most matching labels are generic copies of one drug, so the first few labels
  // can all be the same drug while another drug's single label is never reached.
  // Ask which active ingredients have a matching label, then read the newest
  // label of each (see drug-names.ts).
  let names: string[] = [];
  try {
    const counts = await getJson(`${labelUrl('count=openfda.generic_name.exact')}${encodeURIComponent(search)}`, 'openfda');
    names = distinctIngredients(counts?.results || [], MAX_DRUGS);
  } catch (err: any) {
    if (!none(err)) throw err;
  }
  let results: any[];
  if (names.length > 0) {
    const read = await Promise.all(
      names.map((name) =>
        getJson(
          `${labelUrl('limit=1&sort=effective_time:desc')}${encodeURIComponent(`(${search}) AND openfda.generic_name.exact:"${name.replace(/"/g, '')}"`)}`,
          'openfda',
        )
          .then((d) => d?.results?.[0])
          .catch(() => null),
      ),
    );
    results = read.filter(Boolean);
  } else {
    // Labels with no ingredient name recorded: read the first few as they come.
    try {
      results = (await getJson(`${labelUrl('limit=3')}${encodeURIComponent(search)}`, 'openfda'))?.results || [];
    } catch (err: any) {
      if (none(err)) return [];
      throw err;
    }
  }
  return results.map((r: any) => {
    const brand = r.openfda?.brand_name?.[0];
    const generic = r.openfda?.generic_name?.[0];
    const t = String(r.effective_time || '');
    return {
      kind: 'fda' as const,
      sourceName: 'FDA drug label',
      title:
        [brand, generic && `(${generic.toLowerCase()})`].filter(Boolean).join(' ') ||
        strip(String(r.spl_product_data_elements?.[0] || '')).split(' ').slice(0, 4).join(' ') ||
        'Drug label',
      url: r.set_id ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${r.set_id}` : undefined,
      date: t.length === 8 ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : undefined,
      text: clip(
        `Source type: FDA-approved drug label, found because it mentions the search term. The labels found are not a complete list of treatments for a condition. Indications and usage, from the label: ${strip((r.indications_and_usage || []).join(' '))}`,
      ),
    };
  });
}

async function knowledgeBase(query: string): Promise<Found[]> {
  const d = findDiseaseByName(query);
  if (!d) return [];
  const criteria = (d.diagnosticCriteria?.criteria || []).map((c: any) => c.description || c.name).filter(Boolean).slice(0, 12).join('; ');
  return [
    {
      kind: 'knowledge-base' as const,
      sourceName: 'SecondLook knowledge base',
      title: d.name,
      text: clip(
        [
          `Prevalence estimate: ${d.prevalence?.estimate || 'not recorded'} (${d.prevalence?.classification || 'unclassified'}).`,
          d.diagnosticCriteria?.formalCriteriaName ? `Diagnostic criteria: ${d.diagnosticCriteria.formalCriteriaName}.` : '',
          criteria ? `Criteria: ${criteria}.` : '',
          d.diagnosticCriteria?.minimumForDiagnosis ? `Needed for diagnosis: ${d.diagnosticCriteria.minimumForDiagnosis}.` : '',
          `Data confidence: ${(d as any).confidenceInData || 'not recorded'} (profiles are compiled from Orphanet and other references and are not all human-reviewed).`,
        ]
          .filter(Boolean)
          .join(' '),
      ),
    },
  ];
}

const RUNNERS: Record<SourceKind, (q: string) => Promise<Found[]>> = {
  clinvar,
  pubmed,
  litvar,
  medlineplus,
  clinicaltrials: clinicalTrials,
  fda: fdaLabels,
  'knowledge-base': knowledgeBase,
};

/** Run the lookups in parallel. A failed lookup is logged and yields nothing; it never fails the answer. */
export async function runLookups(requests: LookupRequest[]): Promise<{ sources: SourceItem[]; log: LookupLog[] }> {
  const one = async (req: LookupRequest) => {
    try {
      return { req, found: await RUNNERS[req.kind](req.query), error: undefined as string | undefined };
    } catch (err: any) {
      return { req, found: [] as Found[], error: String(err?.message || err).slice(0, 160) };
    }
  };
  // The lookups run side by side; calls to NCBI's E-utilities queue for their turn (eutilsTurn).
  const done = await Promise.all(requests.map(one));
  // Keep the order the lookups were asked for.
  const settled = requests.map((req) => done.find((d) => d.req === req)!);
  const sources: SourceItem[] = [];
  const log: LookupLog[] = [];
  const seen = new Set<string>();
  for (const { req, found, error } of settled) {
    log.push({ kind: req.kind, query: req.query, results: found.length, ...(error ? { error } : {}) });
    for (const f of found) {
      const key = f.url || `${f.kind}:${f.title}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sources.push({ id: `S${sources.length + 1}`, ...f });
    }
  }
  return { sources, log };
}
