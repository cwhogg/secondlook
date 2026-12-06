/**
 * Common-explanations review — a separate track beside the rare-disease
 * pipeline.
 *
 * The specialists, broadener and synthesizer are all instructed to consider
 * rare and complex conditions only, so when a common condition is the most
 * likely answer the report could not say so. This step asks one head-to-head
 * question in one call: what is the chance that the main explanation of this
 * case is each common candidate, the panel's first-ranked condition, another
 * condition on the panel's list, or neither?
 *
 * Those estimates are parts of one whole and are rescaled to add up to
 * exactly 100. The panel's evidence scores measure criteria fulfilment for
 * one disease at a time and are NOT probabilities, so they are never compared
 * with these numbers.
 *
 * It deliberately does NOT feed back into the ranking: nothing here enters,
 * reorders or rescores differentialDiagnoses, so benchmark results for the
 * ranked list are unaffected by construction. The review is stored in
 * pipelineMetadata.commonReview; what a visitor sees is decided by the
 * deterministic gate in lib/pipeline/common-gate.ts.
 *
 * Fail-soft: any error means no common-explanations block, nothing else.
 */
import { callAnthropic } from '../anthropic';
import type { PatientCase, DiagnosisHypothesis, CommonExplanation, CommonReview, CommonVerdict } from '../types';
import { MODELS } from '@/lib/models';
import { ageShort } from '@/lib/age';
import { setLogContext } from '../pipeline/llm-call-log';
import { normalizeCommonSplit } from '../pipeline/common-gate';

const COMMON_REVIEW_MODEL = MODELS.commonReviewer;

const SYSTEM_PROMPT = `You are a senior general physician reviewing a case that a rare-disease panel has already ranked. The panel was instructed to consider rare and complex conditions only, so its list usually cannot contain a common condition even when one is the most likely answer. Your job is to judge, for this one case, how likely it is that the main explanation is a common condition rather than a condition on the panel's list.

"Common" means a condition a competent generalist, or the first-line specialist for the main complaint, would consider before any rare disease: roughly, conditions affecting more than 1 person in 2,000.

STEP 1: COMMON CANDIDATES
- List at most 4 common conditions that could be the main explanation, best first. If none is a reasonable explanation, return an empty list. An empty list is a good answer; do not pad.
- Do not list a condition the case data already rules out. The panel's ruled-out list is given to you; do not repeat those unless the stated reason is clearly wrong.
- Do not list a condition that is already on the panel's ranked list. Do not name rare diseases. Do not give treatment advice.
- For each: evidenceFor (specific findings from the case), evidenceAgainst (specific findings against it, including anything it fails to explain), settlingTest (the single test or examination that would most efficiently confirm or exclude it).
- unexplained: the findings that NO condition on your common list accounts for well.

STEP 2: LIKELIHOOD (percent, whole numbers, MUST ADD UP TO EXACTLY 100)
Give your best estimate of the chance that each of the following turns out to be the main explanation of this presentation. Treat them as mutually exclusive alternatives:
- each common condition you listed (one number each)
- topRanked: the panel's first-ranked condition
- otherRanked: any other condition on the panel's list (one combined number)
- neither: something on neither list, or it cannot be determined from the information given
How to judge: weigh the specific findings first, both present and reported absent. A common condition earns a high number only when the case's specific findings support it and nothing important is left unexplained; being frequent in the population is not evidence by itself. A rare condition earns a high number only when findings point to it specifically (a confirming test, a characteristic combination), not merely because the panel scored it. The panel's scores measure how well each rare condition's criteria are met; they are not probabilities and need not be consistent with your numbers. When the information is too thin to tell, put the weight on "neither".

STEP 3: VERDICT (exactly one)
- "common-clear": one common condition accounts for the whole picture, no major finding is left unexplained, and nothing in the case points specifically to a rare condition. A generalist reading this case would call it the obvious first explanation.
- "common-plausible": a common condition could be the answer, but something important is unexplained, untested, or out of proportion.
- "rare-favoured": the findings point more specifically to a condition on the panel's list.
- "unclear": not enough to favour either.

Use only the information in the case. Do not assume findings that are not stated.

OUTPUT (JSON only, no markdown fences):
{
  "commonExplanations": [ { "name": "<conventional clinical name>", "likelihood": <integer>, "evidenceFor": ["..."], "evidenceAgainst": ["..."], "settlingTest": "..." } ],
  "topRanked": <integer>,
  "otherRanked": <integer>,
  "neither": <integer>,
  "unexplained": ["..."],
  "verdict": "common-clear" | "common-plausible" | "rare-favoured" | "unclear",
  "oneLine": "<one sentence giving the reason for the verdict>"
}`;

function buildCaseBlock(patientCase: PatientCase): string {
  const symptoms = (patientCase.symptoms || [])
    .map((s) => s.selectedConcept?.name || s.medicalTerm || s.originalPhrase)
    .filter(Boolean);
  const uniqueSymptoms = Array.from(new Set(symptoms)).join(', ');
  const excluded = (patientCase.excludedFindings || []).join(', ');
  // Set by the refine step when the visitor answers "yes" to a clarifying question.
  const confirmed = (((patientCase as any).confirmedFindings as string[] | undefined) || []).join(', ');
  const labs = (patientCase.labResults || [])
    .map((l: any) => {
      const name = l.testName || l.name;
      if (!name) return '';
      const flag = l.flag ? ` [${l.flag}]` : '';
      return `${name}: ${l.value ?? ''}${l.unit ? ` ${l.unit}` : ''}${flag}`;
    })
    .filter(Boolean)
    .slice(0, 80)
    .join('; ');
  const chief = patientCase.chiefComplaint?.description || '';
  return `PATIENT: ${ageShort(patientCase.demographics.age)} ${patientCase.demographics.sex}.

CASE AS SUBMITTED:
${chief}

SYMPTOMS EXTRACTED: ${uniqueSymptoms || '(none)'}
FINDINGS REPORTED ABSENT (negative evidence): ${excluded || '(none)'}
${confirmed ? `FINDINGS CONFIRMED BY THE PATIENT ON FOLLOW-UP: ${confirmed}\n` : ''}${labs ? `LAB RESULTS: ${labs}` : ''}`.trim();
}

const VERDICTS: CommonVerdict[] = ['common-clear', 'common-plausible', 'rare-favoured', 'unclear'];

const asStringArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim()) : [];

export async function reviewCommonExplanations(opts: {
  patientCase: PatientCase;
  ranking: DiagnosisHypothesis[];
  excludedCommon?: Array<{ diagnosis: string; reasonExcluded: string }>;
}): Promise<CommonReview> {
  const { patientCase, ranking, excludedCommon } = opts;
  const rankedBlock = ranking
    .filter((h) => !(h as any).expansionSource)
    .slice(0, 10)
    .map((h, i) => `${i + 1}. ${h.diagnosis} (panel score ${typeof h.evidenceScore === 'number' ? h.evidenceScore : h.confidenceScore})`)
    .join('\n');
  const ruledOutBlock = (excludedCommon || [])
    .map((e) => `- ${e.diagnosis}: ${e.reasonExcluded}`)
    .join('\n');

  const userPrompt = `${buildCaseBlock(patientCase)}

PANEL'S RANKED LIST (rare and complex conditions; panel score 0-100 = how well that condition's criteria are met, not a probability):
${rankedBlock || '(none)'}

COMMON CONDITIONS THE PANEL ALREADY RULED OUT:
${ruledOutBlock || '(none listed)'}

Follow the three steps in the system prompt.`;

  setLogContext({ agentName: 'common-explanations', stageName: 'common-review' });
  let result;
  try {
    result = await callAnthropic({
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 4000,
      model: COMMON_REVIEW_MODEL,
    });
  } finally {
    setLogContext({ agentName: undefined, stageName: undefined });
  }

  const parsed: any = typeof result.content === 'object' && result.content !== null ? result.content : null;
  if (!parsed) throw new Error('common-explanations review returned non-JSON output');

  const rawCandidates: CommonExplanation[] = (Array.isArray(parsed.commonExplanations) ? parsed.commonExplanations : [])
    .map((c: any): CommonExplanation | null => {
      const name = typeof c?.name === 'string' ? c.name.trim() : '';
      const likelihood = Number(c?.likelihood);
      if (!name || !Number.isFinite(likelihood)) return null;
      return {
        name,
        likelihood,
        evidenceFor: asStringArray(c.evidenceFor),
        evidenceAgainst: asStringArray(c.evidenceAgainst),
        settlingTest: typeof c.settlingTest === 'string' ? c.settlingTest.trim() : '',
      };
    })
    .filter((c: CommonExplanation | null): c is CommonExplanation => c !== null);

  // The parts must add up to 100. Rescale whatever came back so they do;
  // if nothing usable came back, fail soft (no block).
  const split = normalizeCommonSplit({
    candidates: rawCandidates,
    topRanked: parsed.topRanked,
    otherRanked: parsed.otherRanked,
    neither: parsed.neither,
  });
  if (!split) throw new Error('common-explanations review returned no usable likelihoods');

  return {
    candidates: split.candidates,
    topRanked: split.topRanked,
    otherRanked: split.otherRanked,
    neither: split.neither,
    verdict: VERDICTS.includes(parsed.verdict) ? parsed.verdict : undefined,
    summary: typeof parsed.oneLine === 'string' ? parsed.oneLine.trim() : '',
    unexplained: asStringArray(parsed.unexplained),
    model: result.model,
    durationMs: result.durationMs,
    tokensUsed: result.tokensUsed,
  };
}
