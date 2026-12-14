/**
 * Finding and fetching source text for the specialty knowledge bases.
 * Every request carries medical search terms or identifiers only.
 *
 *   PubMed, PMC       NCBI E-utilities   https://www.ncbi.nlm.nih.gov/books/NBK25501/
 *   iCite             NIH                https://icite.od.nih.gov/api   (PubMed ids only)
 *   Europe PMC        EMBL-EBI           https://europepmc.org/RestfulWebService
 *
 * The first confirmation pass reads from NCBI. The second, independent pass
 * reads the record and, where it can, the text from Europe PMC.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fetchWithResilience } from '../../lib/llm-retry';
import { scoreCandidate, tierOf, type EvidenceTier, type PubmedCandidate } from '../../lib/assistant/pubmed-rank';

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const KEY = process.env.NCBI_API_KEY ? `&api_key=${encodeURIComponent(process.env.NCBI_API_KEY)}` : '';
const TOOL = `&tool=secondlook${KEY}`;
// NCBI allows 3 requests a second without a key and 10 with one.
const GAP_MS = process.env.NCBI_API_KEY ? 130 : 400;

// NCBI's limit is per address, and several build processes may run at once, so the turn is taken
// through a lock directory they all share: whoever makes it holds it for one gap.
const LOCK = path.join(os.tmpdir(), 'secondlook-ncbi-turn.lock');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function turn(): Promise<void> {
  for (;;) {
    try {
      fs.mkdirSync(LOCK);
      setTimeout(() => {
        try {
          fs.rmdirSync(LOCK);
        } catch {
          /* already gone */
        }
      }, GAP_MS);
      return;
    } catch {
      // Held by another call. A lock left behind by a process that died is cleared after five seconds.
      try {
        if (Date.now() - fs.statSync(LOCK).mtimeMs > 5000) fs.rmdirSync(LOCK);
      } catch {
        /* released meanwhile */
      }
      await sleep(40 + Math.random() * 60);
    }
  }
}

async function get(url: string, label: string, timeoutMs = 30_000): Promise<{ status: number; text: string }> {
  const res = await fetchWithResilience(url, { method: 'GET', headers: { 'User-Agent': 'secondlook-kb-build/1.0' } }, { timeoutMs, maxRetries: 3, label });
  return { status: res.status, text: await res.text() };
}
async function ncbi(query: string, label: string): Promise<string> {
  // "Too many requests" is waited out: up to six tries, each after its own turn and a longer pause.
  for (let attempt = 0; ; attempt++) {
    await turn();
    const res = await fetchWithResilience(`${EUTILS}/${query}${TOOL}`, { method: 'GET', headers: { 'User-Agent': 'secondlook-kb-build/1.0' } }, { timeoutMs: 30_000, maxRetries: 0, label });
    const text = await res.text();
    if (res.status === 200) return text;
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    throw new Error(`${label} ${res.status}`);
  }
}

// Guidelines, consensus statements, systematic reviews, reviews and GeneReviews chapters.
const PREFERRED_TYPES =
  '(GeneReviews[Book] OR guideline[pt] OR practice guideline[pt] OR consensus development conference[pt] OR systematic review[pt] OR meta-analysis[pt] OR review[pt])';

export async function searchPubmed(term: string, retmax: number): Promise<string[]> {
  const body = await ncbi(`esearch.fcgi?db=pubmed&retmode=json&retmax=${retmax}&sort=relevance&term=${encodeURIComponent(term)}`, 'pubmed-search');
  return JSON.parse(body)?.esearchresult?.idlist || [];
}

export interface PubmedRecord {
  pmid: string;
  title: string;
  journal: string;
  year: number;
  pubTypes: string[];
  bookTitle?: string;
  pmcid?: string;
  doi?: string;
  lang: string[];
  tier: EvidenceTier;
}

const strip = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t ]+/g, ' ')
    .trim();

export async function pubmedRecords(pmids: string[]): Promise<Map<string, PubmedRecord>> {
  const out = new Map<string, PubmedRecord>();
  for (let i = 0; i < pmids.length; i += 100) {
    const batch = pmids.slice(i, i + 100);
    const result = JSON.parse(await ncbi(`esummary.fcgi?db=pubmed&retmode=json&id=${batch.join(',')}`, 'pubmed-summary'))?.result || {};
    for (const id of batch) {
      const r = result[id];
      if (!r || r.error) continue;
      const year = Number(String(r.pubdate || r.epubdate || '').slice(0, 4));
      const ids: Array<{ idtype: string; value: string }> = r.articleids || [];
      const pubTypes: string[] = r.pubtype || [];
      out.set(id, {
        pmid: id,
        title: strip(r.title || r.booktitle || ''),
        journal: r.source || r.booktitle || '',
        year: Number.isFinite(year) && year > 1900 ? year : 0,
        pubTypes,
        bookTitle: r.booktitle || undefined,
        pmcid: ids.find((a) => a.idtype === 'pmc')?.value,
        doi: ids.find((a) => a.idtype === 'doi')?.value,
        lang: r.lang || [],
        tier: tierOf({ pubTypes, bookTitle: r.booktitle }),
      });
    }
  }
  return out;
}

async function citationStanding(ids: string[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  if (ids.length === 0) return out;
  try {
    const r = await get(`https://icite.od.nih.gov/api/pubs?pmids=${ids.join(',')}&fl=pmid,nih_percentile`, 'icite', 15_000);
    for (const d of JSON.parse(r.text)?.data || []) out.set(String(d.pmid), typeof d.nih_percentile === 'number' ? d.nih_percentile : null);
  } catch {
    /* rank without citation standing */
  }
  return out;
}

/**
 * Candidate sources for one search lead, best first. Same ranking the assistant
 * uses (guidelines, GeneReviews and reviews first, then well-cited and recent
 * papers). Which of them is read is then chosen for being on the subject
 * (build.ts, chooseSources).
 */
export async function candidatesForLead(query: string): Promise<Array<PubmedRecord & { score: number }>> {
  const preferred = await searchPubmed(`(${query}) AND ${PREFERRED_TYPES}`, 12);
  const general = await searchPubmed(query, 8);
  const ids = [...new Set([...preferred, ...general])];
  if (ids.length === 0) return [];
  const [records, standing] = await Promise.all([pubmedRecords(ids), citationStanding(ids)]);
  const nowYear = new Date().getFullYear();
  return ids
    .map((id) => records.get(id))
    .filter((r): r is PubmedRecord => !!r && r.year > 0)
    .filter((r) => !r.pubTypes.some((t) => /retract/i.test(t)) && !/retired chapter/i.test(r.title))
    .filter((r) => r.lang.length === 0 || r.lang.includes('eng'))
    .map((r) => {
      const c: PubmedCandidate = {
        pmid: r.pmid,
        pubTypes: r.pubTypes,
        bookTitle: r.bookTitle,
        year: r.year,
        nihPercentile: standing.has(r.pmid) ? standing.get(r.pmid) : null,
        relevanceRank: general.indexOf(r.pmid) >= 0 ? general.indexOf(r.pmid) : undefined,
        preferredRank: preferred.indexOf(r.pmid) >= 0 ? preferred.indexOf(r.pmid) : undefined,
      };
      return { ...r, score: scoreCandidate(c, nowYear) };
    })
    .sort((a, b) => b.score - a.score);
}

/** JATS article XML → plain text that keeps headings, list items and table cells apart. */
export function jatsToText(xml: string): { text: string; licence: string } {
  const licence =
    strip((xml.match(/<license[\s>][\s\S]*?<\/license>/) || [''])[0]).slice(0, 400) ||
    strip((xml.match(/<copyright-statement>[\s\S]*?<\/copyright-statement>/) || [''])[0]).slice(0, 400) ||
    'not stated';
  const front = (xml.match(/<article-title>[\s\S]*?<\/article-title>/) || [''])[0];
  const abstract = (xml.match(/<abstract[\s>][\s\S]*?<\/abstract>/g) || []).join('\n');
  const body = (xml.match(/<body[\s>][\s\S]*<\/body>/) || [''])[0];
  // Tables and boxes sometimes sit in <floats-group> or <back>, outside <body>.
  const floats = (xml.match(/<floats-group[\s>][\s\S]*?<\/floats-group>/) || [''])[0];
  const backTables = body.includes('<table-wrap') || floats.includes('<table-wrap') ? '' : (xml.match(/<table-wrap[\s>][\s\S]*?<\/table-wrap>/g) || []).join('\n');
  let s = [front, abstract, body, floats, backTables].join('\n');
  s = s
    .replace(/<ref-list[\s>][\s\S]*?<\/ref-list>/g, ' ')
    .replace(/<xref[^>]*ref-type="bibr"[^>]*>[\s\S]*?<\/xref>/g, '')
    .replace(/<(?:object-id|contrib-group|aff|author-notes|pub-date|history|permissions|counts|funding-group|fn-group|ack|app-group|supplementary-material|inline-formula|tex-math|graphic|media)[\s>][\s\S]*?<\/(?:object-id|contrib-group|aff|author-notes|pub-date|history|permissions|counts|funding-group|fn-group|ack|app-group|supplementary-material|inline-formula|tex-math|graphic|media)>/g, ' ')
    .replace(/<\/(?:td|th)>/g, ' | ')
    .replace(/<\/tr>/g, '\n')
    .replace(/<list-item[^>]*>/g, '\n- ')
    .replace(/<(?:title|label|caption)[^>]*>/g, '\n')
    .replace(/<\/(?:title|p|sec|caption|table-wrap|abstract|label|list)>/g, '\n');
  const text = s
    .split('\n')
    .map((line) => strip(line))
    .filter((line) => line.replace(/[|\s-]/g, '').length > 0)
    .join('\n')
    .replace(/[ ]+\|[ ]+(?=\n|$)/g, '');
  return { text, licence };
}

export interface FetchedText {
  text: string;
  textKind: 'full-text' | 'abstract';
  licence: string;
  from: string;
}

const MIN_FULL_TEXT = 6000;

/** Abstract (or GeneReviews summary) plus the corrections PubMed records for the article. */
export async function pubmedAbstract(pmid: string): Promise<{ abstract: string; corrections: Array<{ type: string; pmid?: string; note: string }> }> {
  const xml = await ncbi(`efetch.fcgi?db=pubmed&retmode=xml&id=${pmid}`, 'pubmed-fetch');
  const parts = [...xml.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map((m) => {
    const label = m[1].match(/Label="([^"]+)"/)?.[1];
    return `${label ? `${label}: ` : ''}${strip(m[2])}`;
  });
  const corrections = [...xml.matchAll(/<CommentsCorrections RefType="([^"]+)">([\s\S]*?)<\/CommentsCorrections>/g)].map((m) => ({
    type: m[1],
    pmid: m[2].match(/<PMID[^>]*>(\d+)<\/PMID>/)?.[1],
    note: strip((m[2].match(/<RefSource>([\s\S]*?)<\/RefSource>/) || ['', ''])[1]),
  }));
  return { abstract: parts.join('\n'), corrections };
}

/** First pass: the text from NCBI (PMC full text when the article is there, otherwise the PubMed abstract). */
export async function fetchFromNcbi(rec: { pmid: string; pmcid?: string; title: string }): Promise<FetchedText | null> {
  if (rec.pmcid) {
    try {
      const xml = await ncbi(`efetch.fcgi?db=pmc&rettype=xml&id=${rec.pmcid.replace('PMC', '')}`, 'pmc-fetch');
      const { text, licence } = jatsToText(xml);
      if (text.length >= MIN_FULL_TEXT) return { text, textKind: 'full-text', licence, from: `NCBI PMC ${rec.pmcid}` };
    } catch {
      /* fall through to the abstract */
    }
  }
  const { abstract } = await pubmedAbstract(rec.pmid);
  if (abstract.length < 400) return null;
  return { text: `${rec.title}\n${abstract}`, textKind: 'abstract', licence: 'not stated (abstract from PubMed)', from: `NCBI PubMed ${rec.pmid}` };
}

export interface EuropePmcRecord {
  title: string;
  year: number;
  journal: string;
  pmcid?: string;
  abstract: string;
  isOpenAccess: boolean;
  retracted: boolean;
}

/** Second pass: the record as Europe PMC holds it. */
export async function europePmcRecord(pmid: string): Promise<EuropePmcRecord | null> {
  const r = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=EXT_ID:${pmid}%20AND%20SRC:MED&format=json&resultType=core`, 'europepmc', 30_000);
  if (r.status !== 200) throw new Error(`europepmc ${r.status}`);
  const hit = JSON.parse(r.text)?.resultList?.result?.[0];
  if (!hit) return null;
  const types: string[] = hit.pubTypeList?.pubType || [];
  return {
    title: strip(hit.title || ''),
    year: Number(hit.pubYear) || 0,
    journal: hit.journalInfo?.journal?.title || hit.bookOrReportDetails?.publisher || '',
    pmcid: hit.pmcid,
    abstract: strip(hit.abstractText || ''),
    isOpenAccess: hit.isOpenAccess === 'Y',
    retracted: types.some((t) => /retract/i.test(t)),
  };
}

/**
 * Second pass: the text fetched again, from Europe PMC where it serves it
 * (open-access full text, or its own copy of the abstract), otherwise a fresh
 * copy from NCBI PMC.
 */
export async function fetchIndependently(rec: { pmid: string; pmcid?: string; title: string }, kind: 'full-text' | 'abstract', epmc: EuropePmcRecord | null): Promise<FetchedText | null> {
  if (kind === 'abstract') {
    if (epmc && epmc.abstract.length >= 400) return { text: `${epmc.title}\n${epmc.abstract}`, textKind: 'abstract', licence: 'not stated (abstract from Europe PMC)', from: `Europe PMC MED/${rec.pmid}` };
    const { abstract } = await pubmedAbstract(rec.pmid);
    return abstract.length >= 400 ? { text: `${rec.title}\n${abstract}`, textKind: 'abstract', licence: 'not stated (abstract from PubMed)', from: `NCBI PubMed ${rec.pmid} (second fetch)` } : null;
  }
  const pmcid = rec.pmcid || epmc?.pmcid;
  if (!pmcid) return null;
  try {
    const r = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/${pmcid}/fullTextXML`, 'europepmc-fulltext', 45_000);
    if (r.status === 200) {
      const { text, licence } = jatsToText(r.text);
      if (text.length >= MIN_FULL_TEXT) return { text, textKind: 'full-text', licence, from: `Europe PMC ${pmcid}` };
    }
  } catch {
    /* fall through */
  }
  const xml = await ncbi(`efetch.fcgi?db=pmc&rettype=xml&id=${pmcid.replace('PMC', '')}`, 'pmc-fetch');
  const { text, licence } = jatsToText(xml);
  return text.length >= MIN_FULL_TEXT ? { text, textKind: 'full-text', licence, from: `NCBI PMC ${pmcid} (second fetch)` } : null;
}

/** Later guidelines or consensus statements that might replace a source (found by its title's own words). */
export async function possibleReplacements(rec: { pmid: string; title: string; year: number }, via: 'pubmed' | 'europepmc'): Promise<Array<{ pmid: string; title: string; year: number; journal: string }>> {
  const stop = new Set(['with', 'from', 'that', 'this', 'their', 'into', 'based', 'report', 'update', 'updated', 'statement', 'guideline', 'guidelines', 'recommendations', 'consensus', 'criteria', 'classification', 'diagnosis', 'diagnostic', 'management', 'international', 'european', 'american', 'society', 'association', 'college', 'league', 'against', 'patients', 'clinical', 'practice', 'revised', 'evidence']);
  const key = [...new Set(rec.title.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 5 && !stop.has(w)))].slice(0, 5);
  if (key.length < 1) return [];
  if (via === 'pubmed') {
    const term = `${key.map((w) => `${w}[ti]`).join(' AND ')} AND (guideline[pt] OR practice guideline[pt] OR consensus development conference[pt] OR criteria[ti] OR guideline*[ti] OR consensus[ti] OR recommendations[ti]) AND ${rec.year + 1}:3000[dp]`;
    const ids = (await searchPubmed(term, 6)).filter((id) => id !== rec.pmid);
    const records = await pubmedRecords(ids);
    return ids.map((id) => records.get(id)).filter((r): r is PubmedRecord => !!r).map((r) => ({ pmid: r.pmid, title: r.title, year: r.year, journal: r.journal }));
  }
  const q = `${key.map((w) => `TITLE:${w}`).join(' AND ')} AND (TITLE:guideline* OR TITLE:criteria OR TITLE:consensus OR TITLE:recommendations) AND PUB_YEAR:[${rec.year + 1} TO 3000] AND SRC:MED`;
  const r = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&resultType=lite&pageSize=6`, 'europepmc-search', 30_000);
  if (r.status !== 200) throw new Error(`europepmc ${r.status}`);
  return (JSON.parse(r.text)?.resultList?.result || [])
    .filter((h: any) => h.pmid && h.pmid !== rec.pmid)
    .map((h: any) => ({ pmid: String(h.pmid), title: strip(h.title || ''), year: Number(h.pubYear) || 0, journal: h.journalTitle || '' }));
}
