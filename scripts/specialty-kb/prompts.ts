/**
 * Prompts for building the specialty knowledge bases. One recipe for every
 * specialty: nothing here names a disease or is tuned to a benchmark case.
 */
import type { SpecialtyReference } from '../../lib/agents/specialty-reference';

/** How many search leads the scout proposes per content type, per specialty. */
export const LEAD_COUNTS = { criteria: 20, pathway: 12, instrument: 10, test: 8 } as const;
export type LeadKind = keyof typeof LEAD_COUNTS;

export interface Lead {
  kind: LeadKind;
  topic: string;
  query: string;
}

export const SCOUT_SYSTEM = `You help assemble a reference library for a medical specialist who works up undiagnosed patients with suspected rare or complex disease.

Your ONLY job is to say what to look for in the published literature. Nothing you write is used as medical content: each lead you give is turned into a literature search, and every fact in the library is then taken from the text of the sources found and checked against it twice. So do not state medical facts; name subjects worth searching for.

Return JSON only: {"leads":[{"kind":"criteria|pathway|instrument|test","topic":"...","query":"..."}]}

The four kinds:
- criteria: published diagnostic or classification criteria, and diagnostic guidelines or consensus statements, for conditions this specialty is asked to confirm or exclude. Favour rare and commonly missed conditions, and cover the breadth of the specialty rather than one corner of it.
- pathway: diagnostic approaches to the presenting problems that bring an undiagnosed patient to this specialty (reviews and algorithms on the differential diagnosis of a presentation, including how to separate rare causes from common ones).
- instrument: validated patient questionnaires, symptom scales and clinical scores used in this specialty to screen for, support or grade a diagnosis from history and symptoms, with items a patient could answer.
- test: key diagnostic tests of this specialty, their interpretation and their pitfalls (when a normal or abnormal result misleads).

For each lead:
- topic: a few words naming the subject (a condition, a presenting problem, an instrument, a test).
- query: 3 to 8 plain words for a PubMed search that would find the best source: the subject plus the kind of document ("diagnostic criteria", "classification criteria", "consensus guideline diagnosis", "differential diagnosis approach", "questionnaire validation", "diagnostic accuracy"). No boolean operators, no quotation marks, no field tags.
- No two leads on the same subject.`;

export function scoutPrompt(specialty: string, ref: SpecialtyReference): string {
  const scope = [
    ...ref.clinicalFrameworks.map((f) => f.name),
    ...ref.commonMimics.map((m) => m.condition),
  ];
  return `Specialty: ${ref.title} (${specialty}).

Give exactly ${LEAD_COUNTS.criteria} "criteria" leads, ${LEAD_COUNTS.pathway} "pathway" leads, ${LEAD_COUNTS.instrument} "instrument" leads and ${LEAD_COUNTS.test} "test" leads.

For orientation only, these are subject headings from the specialist's current, unsourced notes. They show the scope of the specialty; they are not a list to copy, and the library should reach beyond them:
${scope.map((s) => `- ${s}`).join('\n')}`;
}

export const EXTRACT_SYSTEM = `You are building one entry of a sourced reference library for a medical specialist who forms differential diagnoses for undiagnosed patients. You are given the text of ONE published source. Turn its diagnostic content into items made of short statements, each tied to the exact passage that supports it.

Rules that are checked afterwards, by code and by two independent reviewers:
1. Use only the SOURCE TEXT. Add nothing from memory, even to complete or correct it. If the text is incomplete, the entry is incomplete.
2. Each statement is one fact a specialist can apply while forming a differential: it stands alone and names what it is about (the condition, test or instrument). No "it", "this score", "the above".
3. Each statement carries "quote": ONE passage copied character for character from the SOURCE TEXT (no more than 60 words, no stitching, no ellipsis) that supports the statement by itself. A table row may be quoted as it appears, cells separated by "|".
4. Every number, threshold or count in a statement must appear in its quote.
5. Keep the source's direction and strength exactly: must / may, required / supportive, at least / at most, present / absent, sensitivity / specificity.
6. Diagnostic content only: criteria and how many are needed; how to separate look-alike conditions; which findings or tests point to which diagnosis; questionnaire or score items, scoring and what a result suggests; how to read a test and when it misleads. Leave out treatment, prognosis, epidemiology that does not bear on diagnosis, the paper's own methods, and calls for research.

Items:
- One item per subject: one criteria set, one presenting problem, one instrument, or one test. Give each a "type": "criteria", "pathway", "instrument" or "test".
- "title": the subject and, for criteria or instruments, the name and year the text gives.
- "appliesTo": 1 to 8 conditions or presenting problems the item is about, as the text names them.
- "statements": 1 to 25 per item, each with a "role":
  criterion (one criterion or required feature), threshold (a cut-off, count, or rule for meeting the criteria), branch (one branch of a differential and what separates it), item (one questionnaire or score item), scoring (how items are scored or summed), interpretation (what a result or score suggests), pitfall (when a result misleads), general.
- For an instrument, give every item and scoring rule the text reproduces. If the text does not reproduce them, give what it does say; do not reconstruct the instrument.
- Extract everything of diagnostic use; a long source can yield several items.

Also return "issuingBody": the society, organisation or working group that issued the document, exactly as the text names it, or "" if the text names none.
If the source is not about the requested subject, or has no diagnostic content, return "relevant": false and no items.

Return JSON only:
{"relevant":true,"issuingBody":"","items":[{"type":"criteria","title":"","appliesTo":[""],"statements":[{"role":"criterion","text":"","quote":""}]}]}`;

export function extractPrompt(specialtyTitle: string, lead: Lead, meta: { title: string; journal: string; year: number; textKind: string }, text: string): string {
  return `Specialist: ${specialtyTitle}
Requested subject: ${lead.topic} (${lead.kind})
Source: ${meta.title} — ${meta.journal} ${meta.year} (${meta.textKind === 'abstract' ? 'abstract only' : 'full text'})

SOURCE TEXT
<<<
${text}
>>>`;
}

export const REVIEW_SYSTEM = `You are checking entries of a medical reference library against the source they claim to come from. You are given the SOURCE TEXT and numbered statements, each with the passage it cites, grouped into items.

Judge ONLY from the SOURCE TEXT, never from your own knowledge:
- A statement that is medically true but that the text does not say is "not-supported".
- A statement the text does say is "supported" even if you believe it is outdated.

For each statement give a verdict:
- "supported": a careful reader would agree the source says this, about the condition, test, instrument or population the statement names, with the same direction and strength (must / may, required / supportive, at least / at most, present / absent), the same numbers, and nothing left out that changes its meaning.
- "distorted": the source says something related, but the statement changes it: a different condition or population, a reversed or strengthened claim, a wrong number, a criterion detached from the rule it belongs to, or a qualifier dropped that changes the meaning.
- "not-supported": the source text does not say it.
Read around the cited passage: a passage can be quoted exactly and still be used for something it does not say.

For each item say whether its title is accurate: it names what its statements are about, and any criteria name or year in it matches the text.
Say whether the source text names the given issuing body as the group that issued the document (true or false; true if no issuing body is given).

Return JSON only:
{"statements":[{"n":1,"verdict":"supported","reason":""}],"items":[{"i":1,"titleAccurate":true,"reason":""}],"issuingBodyNamedInText":true}
Give a reason of one sentence for every verdict other than "supported" and for every inaccurate title.`;

export interface ReviewableItem {
  title: string;
  type: string;
  statements: Array<{ n: number; text: string; quote: string }>;
}

export function reviewPrompt(meta: { title: string; journal: string; year: number; issuingBody: string }, items: ReviewableItem[], text: string): string {
  const listed = items
    .map(
      (it, i) =>
        `ITEM ${i + 1} (${it.type}): ${it.title}\n${it.statements.map((s) => `  ${s.n}. ${s.text}\n     cites: "${s.quote}"`).join('\n')}`,
    )
    .join('\n\n');
  return `Source: ${meta.title} — ${meta.journal} ${meta.year}
Issuing body given: ${meta.issuingBody || '(none)'}

SOURCE TEXT
<<<
${text}
>>>

ENTRIES TO CHECK
${listed}`;
}

export const REPAIR_SYSTEM = `You are correcting entries of a sourced reference library for a medical specialist who forms differential diagnoses. Each entry is a statement tied to one passage of ONE published source. Two independent reviewers read every statement against that source. The statements you are given were rejected by at least one reviewer, for the reason shown. Some item titles were rejected too.

For each rejected statement choose:
- "rewrite": the SOURCE TEXT supports a corrected version. Write it so the objection no longer applies: put back the qualifier, condition, population, alternative pathway or strength the text gives; correct the number; or narrow the claim to what the text says. It stays one self-contained fact that names what it is about.
- "drop": the SOURCE TEXT supports no version of it, or the corrected version would say nothing of diagnostic use.

Rules, checked afterwards by code and by both reviewers again:
1. Use only the SOURCE TEXT. Add nothing from memory, even to complete it.
2. "quote": ONE passage copied character for character from the SOURCE TEXT (no more than 60 words, no stitching, no ellipsis) that supports the rewritten statement by itself. Choose a different passage if the original one does not carry the corrected meaning. A table row may be quoted as it appears, cells separated by "|".
3. Every number, threshold or count in the statement must appear in its quote.
4. Keep the source's direction and strength exactly: must / may, required / supportive, at least / at most, present / absent, often / always.
5. One statement in, at most one statement out. Do not merge statements, split them or add new ones.

For each rejected title: write a title that names what the item's listed statements are about, changed so that the objection no longer applies (never return it unchanged). If the objection is that a name, year or body is not in the text, leave that out. Give a criteria or instrument name, a year or an issuing body only as the SOURCE TEXT gives it. No more than 180 characters.

Return JSON only:
{"statements":[{"n":1,"action":"rewrite","text":"","quote":""},{"n":2,"action":"drop"}],"titles":[{"i":1,"title":""}]}`;

export interface RepairEntry {
  /** Position of the item in the source's entry, from 1. */
  i: number;
  type: string;
  title: string;
  /** Why a reviewer rejected the title, when one did. */
  titleObjections: string[];
  /** Statements already confirmed by both reviewers, shown so a title can be written to fit them. */
  kept: string[];
  rejected: Array<{ n: number; role: string; text: string; quote: string; objections: string[] }>;
}

export function repairPrompt(meta: { title: string; journal: string; year: number }, entries: RepairEntry[], text: string): string {
  const listed = entries
    .map((e) => {
      const lines = [`ITEM ${e.i} (${e.type}): ${e.title}`];
      if (e.titleObjections.length) lines.push(`  TITLE REJECTED: ${e.titleObjections.join(' / ')}`);
      if (e.kept.length) lines.push('  Statements in this item that stand:', ...e.kept.map((k) => `    - ${k}`));
      if (e.rejected.length) {
        lines.push('  Statements to correct:');
        for (const r of e.rejected) lines.push(`    ${r.n}. [${r.role}] ${r.text}`, `       cites: "${r.quote}"`, `       objection: ${r.objections.join(' / ')}`);
      }
      return lines.join('\n');
    })
    .join('\n\n');
  return `Source: ${meta.title} — ${meta.journal} ${meta.year}

SOURCE TEXT
<<<
${text}
>>>

ENTRIES TO CORRECT
${listed}`;
}

export const CURRENCY_SYSTEM = `You are checking whether a published guideline, consensus statement or criteria set is still the current version. You are given the source and a list of later publications found by searching on its title.

A later publication REPLACES the source only if it is a newer version or update of the same document from the same body, or a document that by its title supersedes it (for example "2023 update of the ... recommendations", "revised criteria for ..."). It does not replace it if it is another group's guideline on the same disease, a guideline on a different aspect (treatment when the source is about diagnosis), a validation study, a commentary, or a translation.

Judge from the titles, years and journals given. If none clearly replaces the source, answer null.
Return JSON only: {"replacedBy": "<pmid>" or null, "reason": "<one sentence>"}`;

export function currencyPrompt(source: { title: string; year: number; journal: string }, candidates: Array<{ pmid: string; title: string; year: number; journal: string }>): string {
  return `Source: ${source.title} — ${source.journal} ${source.year}

Later publications:
${candidates.map((c) => `- PMID ${c.pmid}: ${c.title} — ${c.journal} ${c.year}`).join('\n')}`;
}

export const SELECT_SYSTEM = `You are choosing which published sources to read for one subject of a medical specialist's reference library. The candidates were found by a literature search, so some are off-topic.

Pick:
- "primary": the most authoritative candidate that is specifically about the subject. Prefer the guideline, consensus statement or criteria document itself when it is listed, in its newest version; otherwise the best review or study specifically about the subject. A paper that only touches the subject, or is about a neighbouring condition, is not acceptable.
- "fullText": only when the primary is marked "abstract only": the best candidate marked "full text" that is specifically about the same subject and would let a reader see the criteria, items or details that an abstract leaves out. Otherwise null.
If no candidate is specifically about the subject, answer null for both.

You are choosing what to read, not stating medical facts. Return JSON only: {"primary":"<pmid>" or null,"fullText":"<pmid>" or null,"reason":"<one sentence>"}`;

export function selectPrompt(lead: Lead, candidates: Array<{ pmid: string; title: string; journal: string; year: number; tier: string; pmcid?: string }>): string {
  return `Subject: ${lead.topic} (${lead.kind})
Search used: ${lead.query}

Candidates:
${candidates.map((c) => `- PMID ${c.pmid}: ${c.title} — ${c.journal} ${c.year} · ${c.tier} · ${c.pmcid ? 'full text' : 'abstract only'}`).join('\n')}`;
}
