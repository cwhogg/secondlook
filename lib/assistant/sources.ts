/**
 * Lookups the assistant may make for a question. Each sends only a short
 * medical search term (a gene and variant, a condition, a drug) — never the
 * visitor's narrative — and returns results with their source, link and date.
 *
 *   ClinVar, PubMed   NCBI E-utilities   https://www.ncbi.nlm.nih.gov/books/NBK25501/
 *   ClinicalTrials    API v2             https://clinicaltrials.gov/data-api/api
 *   FDA drug labels   openFDA            https://open.fda.gov/apis/drug/label/
 *   Knowledge base    local disease profiles
 */
import { fetchWithResilience } from '../llm-retry';
import { findDiseaseByName } from '../knowledge';
import type { LookupLog, SourceItem, SourceKind } from '../types/assistant';

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
// NCBI allows 3 requests a second without a key and 10 with one (free). Set NCBI_API_KEY to raise it.
const TOOL = `tool=secondlook&${process.env.NCBI_API_KEY ? `api_key=${encodeURIComponent(process.env.NCBI_API_KEY)}&` : ''}`;
const MAX_TEXT = 2400;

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
const clip = (s: string, n = MAX_TEXT) => (s.length > n ? `${s.slice(0, n)}…` : s);
const strip = (s: string) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

type Found = Omit<SourceItem, 'id'>;

async function clinvar(query: string): Promise<Found[]> {
  const search = await getJson(
    `${EUTILS}/esearch.fcgi?${TOOL}db=clinvar&retmode=json&retmax=3&term=${encodeURIComponent(query)}`,
    'clinvar',
  );
  const ids: string[] = search?.esearchresult?.idlist || [];
  if (ids.length === 0) return [];
  const summary = await getJson(`${EUTILS}/esummary.fcgi?${TOOL}db=clinvar&retmode=json&id=${ids.join(',')}`, 'clinvar');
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

async function pubmed(query: string): Promise<Found[]> {
  const search = await getJson(
    `${EUTILS}/esearch.fcgi?${TOOL}db=pubmed&retmode=json&retmax=4&sort=relevance&term=${encodeURIComponent(query)}`,
    'pubmed',
  );
  const ids: string[] = search?.esearchresult?.idlist || [];
  if (ids.length === 0) return [];
  const summary = await getJson(`${EUTILS}/esummary.fcgi?${TOOL}db=pubmed&retmode=json&id=${ids.join(',')}`, 'pubmed');
  const xml = await getText(`${EUTILS}/efetch.fcgi?${TOOL}db=pubmed&rettype=abstract&retmode=xml&id=${ids.join(',')}`, 'pubmed');
  // One <PubmedArticle> per id, in order; pull each abstract by its PMID.
  const abstracts = new Map<string, string>();
  for (const article of xml.split('<PubmedArticle>').slice(1)) {
    const pmid = article.match(/<PMID[^>]*>(\d+)<\/PMID>/)?.[1];
    const parts = [...article.matchAll(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/g)].map((m) => strip(m[1]));
    if (pmid && parts.length) abstracts.set(pmid, parts.join(' '));
  }
  return ids
    .map((id) => ({ id, r: summary?.result?.[id] }))
    .filter((x) => x.r && abstracts.get(x.id))
    .map(({ id, r }) => ({
      kind: 'pubmed' as const,
      sourceName: 'PubMed',
      title: `${strip(r.title || '')} ${r.source ? `(${r.source})` : ''}`.trim(),
      url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
      date: r.pubdate,
      text: clip(`Publication type: ${(r.pubtype || []).join(', ') || 'not stated'}. Abstract: ${abstracts.get(id)}`),
    }));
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

async function fdaLabels(query: string): Promise<Found[]> {
  const q = query.replace(/"/g, '');
  const search = `indications_and_usage:"${q}" OR openfda.generic_name:"${q}" OR openfda.brand_name:"${q}"`;
  let data: any;
  try {
    data = await getJson(`https://api.fda.gov/drug/label.json?limit=3&search=${encodeURIComponent(search)}`, 'openfda');
  } catch (err: any) {
    if (/ 404$/.test(err?.message || '')) return []; // openFDA answers 404 for "no matches"
    throw err;
  }
  return (data?.results || []).map((r: any) => {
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
      text: clip(`Indications and usage, from the FDA-approved label: ${strip((r.indications_and_usage || []).join(' '))}`),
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
  // ClinVar and PubMed share NCBI's request limit, so those run one after
  // another with a short pause; the other sources run alongside them.
  const isNcbi = (r: LookupRequest) => r.kind === 'clinvar' || r.kind === 'pubmed';
  const ncbi = (async () => {
    const out = [];
    for (const req of requests.filter(isNcbi)) {
      out.push(await one(req));
      await new Promise((r) => setTimeout(r, process.env.NCBI_API_KEY ? 120 : 400));
    }
    return out;
  })();
  const others = Promise.all(requests.filter((r) => !isNcbi(r)).map(one));
  const done = [...(await ncbi), ...(await others)];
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
