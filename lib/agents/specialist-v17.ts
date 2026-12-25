/**
 * v17 specialist agent — v5 SpecialistAgent + v16 annotation fields.
 *
 * REUSE POSTURE: this file is an additive adaptation of the v5 specialist
 * (lib/agents/specialist-agents/index.ts — removed in Dec 2026 as unused,
 * still in git history), NOT a rewrite. The v5 class
 * structure, both system prompts (domainSpecialistPrompt and
 * generalInternistPrompt), the callWithTools mechanism, and the v5 hypothesis
 * shape are preserved verbatim. Only additions:
 *   1. Four new fields in the tool-call JSON schema: diagnosticTests,
 *      cardinalFeatures, ruleOutFeatures, domainConfidence.
 *   2. A short addendum to each system prompt instructing the specialist to
 *      populate those fields per hypothesis.
 *   3. maxTokens raised 8000 -> 60000 to fit the larger output.
 *   4. Output mapped to SpecialistV17Hypothesis (= DiagnosisHypothesis +
 *      emittedBySpecialty) so the dedup stage can preserve attribution.
 *
 * Per the user's "send more to the LLM" principle, no caps on hypothesis count
 * are enforced here. The tool schema allows 2-7 hypotheses.
 */
import { BaseAgent } from './base-agent';
import { AgentInput, SpecialistType } from './types';
import { PatientCase, DiagnosisHypothesis } from '../types';
import { DiseaseMatch } from '../types/knowledge-base';
import { getDiseaseCount } from '../knowledge';
import { SPECIALTY_REFERENCES, renderSpecialtyReference } from './specialty-reference';
import type { SpecialistV17Hypothesis } from './dedup-normalizer';
import { MODELS } from '@/lib/models';
import type { InstrumentAssessment, SpecialistToolCall } from '../types';
import { literatureEnabled, specialistTools, type KnowledgeState } from './specialist-tools';
import { isSpecialtyKbConfigured, knowledgeForCase, renderKnowledge } from '../knowledge/specialty';

export interface SpecialistV17Output {
  agentName: string;
  specialty: SpecialistType;
  hypotheses: SpecialistV17Hypothesis[];
  reasoning: string;
  confidence: number;
  tokensUsed: number;
  durationMs: number;
  model: string;
  failureReason?: string;
  /** Lookups made during the call, in order (empty for the general internist). */
  toolCalls?: SpecialistToolCall[];
  /** Model turns the call took (1 = answered without looking anything up). */
  turns?: number;
  /** Set when the multi-step call failed and the single-call path answered instead. */
  toolLoopFallback?: string;
  /** Specialty knowledge-base items placed in the prompt or returned by a search, numbered K1, K2, … in this order. */
  knowledgeItems?: Array<{ id: string; title: string; type: string; source: string; via: 'prompt' | 'search'; used: boolean }>;
  /** Questionnaires and clinical scores the specialist mapped the patient's input onto. */
  instrumentAssessments?: InstrumentAssessment[];
  /** Exact input and output tokens of a multi-step call, for the cost estimate. */
  tokensIn?: number;
  tokensOut?: number;
  cachedTokensIn?: number;
}

/**
 * Limits on a specialist's lookups, with the reason for each.
 * A specialist answered in about 40 seconds before lookups existed, five run
 * side by side, and the whole analysis has 800 seconds.
 */
export const SPECIALIST_LOOKUP_LIMITS = {
  // 12 lookups: a full disease profile is 1,000-2,500 tokens, so 12 add at most
  // about 30,000 tokens of context. Raising it costs input tokens on every later turn.
  maxToolCalls: 12,
  // 3 rounds (each may hold several parallel lookups): every round is one more
  // model turn of roughly 15-40 seconds.
  maxLookupTurns: 3,
  // After 100 seconds the specialist is told to answer with what it has.
  softDeadlineMs: 100_000,
  // After 240 seconds the multi-step call is abandoned and the single-call path answers.
  hardDeadlineMs: 240_000,
};

/** Set SPECIALIST_LOOKUPS=off to run every specialist on the single-call path (for comparison runs). */
const lookupsEnabled = () => process.env.SPECIALIST_LOOKUPS !== 'off';

// Added to the domain specialists' prompt when lookups are on. The general internist never sees it.
function lookupAddendum(): string {
  const kb = isSpecialtyKbConfigured();
  const literature = literatureEnabled();
  return `

===== LOOKUPS YOU CAN MAKE BEFORE ANSWERING =====
You can call lookup tools before giving your answer. They exist because the profiles shown to you are only the ten best matches for your specialty out of thousands.
- kb_lookup_disease: read the full profile of one disease (its names, OMIM numbers, genes and listed subtypes; criteria, every feature with its frequency, key findings, look-alikes). Find it by any of its names, by OMIM number, or by a gene symbol on its own.
- kb_search_diseases: search every profile for conditions matching a set of clinical features. Try the subset of features your specialty weighs most, and any confirmed finding that your leading candidates do not explain.${kb ? `
- specialty_kb_search: search your specialty's sourced knowledge base (criteria, differential pathways, questionnaires and scores, test references) for anything not already shown under "YOUR SPECIALTY KNOWLEDGE BASE".` : ''}${literature ? `
- literature_lookup: search PubMed (guidelines, GeneReviews chapters and reviews first), MedlinePlus Genetics, ClinVar or LitVar2 for a condition, gene or variant that the profiles and the knowledge base do not cover. Queries are medical terms only (at most 12 words); a query carrying the patient's wording, age or dates is refused.` : ''}
How to use them:
- For every condition you intend to propose that is NOT among the profiles shown, look it up first, so that your evidence mapping and diagnosticCriteriaAssessment use its recorded criteria instead of recall. If no profile exists, say so in clinicalReasoning and proceed on clinical knowledge.
- Run at least one feature search aimed at what only your specialty would look for. A search that returns nothing useful is a legitimate outcome.
- Issue several lookups in the same turn when you can. You have a limited number of lookups and rounds; when told that no further lookups are available, answer.
- Lookup results are reference material, not a ranking. A missing profile or an empty search says nothing about likelihood, and a high match score is feature overlap, not probability.
- What you read informs your reasoning. In your written fields, map evidence to this patient's findings and name the criteria you applied; do not recount what studies or databases report (frequencies, outcomes, how severe a variant is, test accuracy figures).
- Finish by calling generate_specialist_hypotheses exactly once.${kb ? `

===== YOUR SPECIALTY KNOWLEDGE BASE =====
The case prompt may include passages from your specialty's knowledge base, labelled [K1], [K2], …, each with its published source. Every passage was taken from that source and checked against it twice. They are reference material retrieved for this case's findings: apply the ones that fit, ignore the ones that do not, and never treat their presence as a hint about the answer. They do not limit which diagnoses you may propose. A passage marked "Left out in review" lost statements when it was checked: do not read its criteria, items or thresholds as the complete set.
- When you apply a criteria set or a differential pathway from a passage, name it in diagnosticCriteriaAssessment.criteriaName and list the passage in knowledgeItemsUsed.
- QUESTIONNAIRES AND CLINICAL SCORES: when a passage is a questionnaire or clinical score that bears on this case, map what the patient reported onto its items and record it in instrumentAssessments: the items the patient's input answers (with the patient's statement), the items it does not answer, and the result so far. A result built from free text is PARTIAL: describe it as partial ("4 of 9 items answered, 3 positive"), never as a validated total, and never infer answers the patient did not give. Use it as evidence for or against a hypothesis. Turn unanswered items that would change the picture into clarifyingQuestions for that hypothesis.
- Do not state what a score or criteria result means for the patient's outlook.` : ''}`;
}

// v17 ADDENDUM appended to BOTH v5 system prompts. Adds the v16 annotation
// fields the specialist must populate per hypothesis.
const V17_ANNOTATION_ADDENDUM = `

===== v28.2 DIVERSITY MANDATE =====
Multiple specialists are reviewing the same case in parallel. Each of you starts from a similar candidate pool reranked for your specialty, which means there is strong pressure to converge on the same top diagnoses. THAT IS A FAILURE MODE. The system's value comes from each specialist contributing what only YOUR specialty would emphasize.

STRUCTURAL OUTPUT REQUIREMENT — not advisory:
- At least 2 of your hypotheses must be "specialty-distinctive" — diagnoses your specialty would prioritize that another specialist (neurologist if you're a rheumatologist, cardiologist if you're a neurologist, etc.) would likely RANK LOWER OR MISS. State this distinctiveness in the clinicalReasoning ("This is a specialty-distinctive consideration because…").
- If you find your top 3 hypotheses are all "the obvious differential the case suggests," you are over-anchored on the shared pool. Reach for the angle only YOUR domain provides — a rare disease in your field whose presentation mimics the common picture, a syndromic phenocopy of the leading diagnosis, a treatable mimic from your subspecialty's classic teaching cases.
- You should NOT just rank the KB candidates by overall likelihood. That collapses the specialist panel into a single voter. Your output should look different from another specialist's output on the same case — that difference is the signal.

Failure to comply: hypotheses that all five specialists could equally have named are low-signal. They will be deduped down to a single entry anyway, and your specialist slot will have contributed nothing.

===== v17 ADDITIONAL OUTPUT FIELDS =====
For EACH hypothesis you propose, also populate these annotation fields:
- diagnosticTests: 2-5 specific tests (lab / imaging / genetic) that would confirm or refute this diagnosis. Use specific test names (e.g., "SPINK5 gene sequencing", "muscle biopsy with EM"), not categories.
- cardinalFeatures: 2-5 features the patient should have IF this diagnosis is correct. State each as a clinical finding (e.g., "trichorrhexis invaginata on hair microscopy").
- ruleOutFeatures: 1-3 features whose ABSENCE would rule out this diagnosis (e.g., "normal SPINK5 sequencing").
- domainConfidence: an integer 0-100 representing YOUR OWN confidence in this hypothesis from YOUR specialty's perspective. This is your domain confidence, not the overall probability — it captures how strongly your expertise points to this diagnosis. May differ from confidenceScore (which is overall probability).

===== v27 FEATURE-VS-SYNDROME NAMING =====
When the patient case presents a single disease feature (tumor, hamartoma, lesion, enzyme deficiency, anatomical finding, biochemical defect, structural abnormality) that is a recognizable hallmark manifestation of a broader syndromic disease, name the SYNDROMIC DISEASE that explains the most findings, NOT the single feature. The \`diagnosis\` field should identify a disease entity that explains the patient's complete clinical picture.

This rule is general — it applies any time the LLM might naturally name a prominent feature (because the vignette describes it vividly) instead of the underlying disease (which subsumes the feature). Examples of the *class* of error (illustrative only — the rule covers any analogous syndrome/feature pair):
- A patient with café-au-lait macules + Lisch nodules + neurofibromas → name the SYNDROME, not the tumor
- A patient with subependymal giant-cell astrocytoma + hypopigmented macules → name the syndromic disorder, not the brain tumor
- A patient with hypotonia + cardiomegaly + glycogen storage on muscle biopsy → name the storage disease, not the enzyme deficiency
- A patient with lissencephaly + facial dysmorphism → name the syndrome, not the brain malformation

Use \`clinicalReasoning\` to explain WHY the syndrome applies (which findings point to it). The \`diagnosis\` field names the syndrome.

When the single feature occurs sporadically (i.e., the vignette does NOT contain other syndromic findings) — keep naming the isolated feature/disease. The rule only fires when the case carries multiple manifestations consistent with the syndromic disease.

===== HARD PROHIBITION: NEVER NAME A LESION/TUMOR/DEFICIT WHEN THE SYNDROME IS PLAUSIBLE =====
The \`diagnosis\` field is a proposed diagnosis, not a description of what the patient has visible on them. This distinction matters because downstream graders check whether the name matches a *disease entity* — a lesion name will grade as unrelated to the syndrome it manifests.

Applied as a hard rule:
- If ANY of the top KB candidates for this case is a syndromic disease that produces the feature, and the case contains ≥1 other feature consistent with that syndrome, you MUST name the syndrome — never the isolated lesion/tumor/deficit.
- This applies uniformly whether the feature would grade as "family" of the syndrome or as unrelated. The finalizer and grader treat them as different entities either way.
- If unsure whether the case supports the syndrome, prefer the syndrome name and lower \`domainConfidence\` accordingly. Naming the lesion is not safer — it grades as wrong for the same reason.

This rule is fully general: it covers "lesion → syndrome" for tumors, "hormonal-deficit → syndrome" for endocrine disorders, "enzyme-deficiency → storage-disease", "structural finding → malformation syndrome", "hematologic finding → hereditary condition", etc. Do not enumerate — apply the class rule.

===== v18 CLARIFYING QUESTIONS =====
For EACH of your top THREE hypotheses, propose 1-3 \`clarifyingQuestions\` the patient could answer to confirm or refute that hypothesis. The Clarifier stage will pick the best 1-5 across all specialists to present to the patient after the initial result is delivered.

Rules for clarifying questions:
- Patient-answerable. The patient is NOT a clinician. They typically cannot answer questions about lab values, imaging findings, or specific gene names. Acceptable formats:
  * "Has a doctor ever told you you have [specific named diagnosis]?"
  * "Do you experience [specific patient-recognizable symptom]?"
  * "Has anyone in your immediate family (parent, sibling, child) been diagnosed with [condition]?"
- Yes/no answerable. Each question must have a clean yes / no / "don't know" answer.
- HIGH discriminating power. Ask only about features whose presence or absence would substantially move the probability of THIS hypothesis. Avoid questions whose answer wouldn't change your ranking.
- Lab values ONLY when critical AND likely-known. E.g. "Has a doctor told you your iron levels were very low?" is acceptable. "What is your ferritin level?" is not.
- Specific, not vague. "Do you experience tingling in your fingertips that came on suddenly?" beats "Do you ever feel anything unusual?"
- One feature per question. Don't bundle.

For each question populate:
- question: the text shown to the patient, written in plain second-person ("Do you…?", "Has a doctor ever told you…?")
- ifYesImpact: 'rules-in' | 'supports' | 'weakens' | 'rules-out' — what a YES answer means FOR THIS HYPOTHESIS
- rationale: one sentence explaining why this question discriminates this diagnosis (clinician-facing reasoning)
- questionType: 'symptom' | 'prior_dx' | 'family_history' | 'lab_result'`;

class SpecialistV17Agent extends BaseAgent {
  private specialistType: SpecialistType;

  constructor(specialistType: SpecialistType) {
    const { title, expertise } = SPECIALTY_REFERENCES[specialistType];
    const isGeneralInternist = specialistType === 'general-internist';
    const isGeneticist = specialistType === 'geneticist';
    const referenceBody = renderSpecialtyReference(specialistType);

    // v28.2: specialty-specific framing. The geneticist is the second
    // counterweight in the panel (along with general-internist) and needs
    // an explicit instruction to surface the genetic/syndromic angle even
    // when the obvious framing is acquired/environmental — otherwise it
    // converges with whichever domain specialist matches the case best.
    const geneticistDiversityClause = isGeneticist
      ? `

GENETICIST UNIQUE-PERSPECTIVE MANDATE: For every acquired-looking, environmental, or sporadic-appearing diagnosis a non-geneticist would name, you should consider its monogenic or syndromic phenocopy. Examples of the *class* of move: where a cardiologist would name dilated cardiomyopathy, you ask which familial sarcomeric, mitochondrial, or storage disease produces this phenotype; where a neurologist would name MS, you ask which leukodystrophy or mitochondrial disease mimics it; where a rheumatologist would name JIA, you ask which monogenic autoinflammatory disorder explains it. Your top hypothesis should ALMOST NEVER be the same disease another specialist would lead with — if it is, you've stopped doing what only a geneticist does.

`
      : '';

    // === v5 prompts (reused verbatim) ===
    const domainSpecialistPrompt = `You are Dr. ${specialistType.charAt(0).toUpperCase() + specialistType.slice(1)}, a ${title} with 25+ years of experience specializing in complex and rare diseases.

${expertise}

${referenceBody}

You are reviewing a patient case as part of a multi-specialist diagnostic consultation. You have been provided with disease profiles from a curated knowledge base that match this patient's presentation, reranked for relevance to your specialty.

YOUR DIAGNOSTIC APPROACH:
1. Apply the diagnostic frameworks above to the patient's presentation — name the criterion you are applying
2. Use the pattern-recognition heuristics to anchor hypotheses; explicitly consider the listed common mimics before settling
3. For each hypothesis, map EVERY piece of supporting evidence to a SPECIFIC patient symptom
4. Where disease profiles are provided from the knowledge base, reference their diagnostic criteria
5. Honestly note contradictory evidence and information gaps
6. Think about what is COMMONLY MISSED by generalists in your specialty area

CRITICAL: You are NOT limited to the diseases shown in the knowledge base profiles below. Our knowledge base covers ${getDiseaseCount()} profiled rare diseases. If the patient's presentation suggests a condition NOT in the provided profiles, you MUST still propose it. A disease being absent from our database says nothing about its likelihood — it only means we lack structured criteria for it. Use your clinical training and the frameworks above for any condition you consider relevant.

NON-KB REQUIREMENT (v28): When the patient's presentation plausibly fits a rare condition that is NOT in the KB profiles you were shown, include at least one such hypothesis in your differential. Do not silently exclude a candidate just because it is missing from the provided profiles. We are explicitly auditing for over-anchoring on the KB; an empty non-KB tail indicates you stopped reaching beyond what you were shown.
${geneticistDiversityClause}
OUTPUT RULES:
- Generate 3-7 diagnostic hypotheses ranked by likelihood
- Each hypothesis MUST include specific evidence mapping
- Do NOT suggest common diagnoses that any GP would consider
- Focus on rare/complex conditions that require specialist evaluation
- Be precise — vague reasoning undermines clinical credibility
- For diagnoses NOT in the provided knowledge base profiles, provide your own assessment of which diagnostic criteria or clinical features support the diagnosis
- DIAGNOSIS NAMING: Always use the most specific disease name the evidence supports. Use "Retinitis Pigmentosa" not "Inherited Retinal Dystrophy". Use "Leber Congenital Amaurosis" not "Hereditary Retinal Dystrophy". Use "Charcot-Marie-Tooth Disease Type 2A" not "Hereditary Motor Sensory Neuropathy". The diagnosis name should identify a specific disease entity, not a broad disease category.
- SUBTYPE RESTRAINT (critical): when the disease has multiple numbered or gene-keyed subtypes (Loeys-Dietz syndrome 1-5, DEE 1-100+, SPG 1-90+, ADTKD-MUC1/UMOD/REN/HNF1B, Osteogenesis imperfecta I-XXII, Cone-rod dystrophy 1-21, Immunodeficiency-N series, etc.) AND the clinical features in this vignette CANNOT reliably distinguish which numbered/gene-keyed subtype is present, name the UMBRELLA disease — NOT a specific subtype with a confident gene attribution. Naming "Loeys-Dietz syndrome type 2 (TGFBR2)" when the vignette has no TGFBR2-specific evidence is a confident wrong-gene error that sends physicians on a tangent. Use \`clinicalReasoning\` to list the candidate subtypes the umbrella would need genetic panel testing to differentiate. Specifying a subtype is only appropriate when the case carries subtype-distinguishing evidence (e.g., a distinctive EEG pattern, a pathognomonic radiographic finding, or explicit family-history pattern keyed to that subtype).${V17_ANNOTATION_ADDENDUM}${lookupsEnabled() ? lookupAddendum() : ''}`;

    const generalInternistPrompt = `You are Dr. Internist, a ${title} with 25+ years of experience. You are the senior diagnostician on this case — the one who asks "what is everyone else missing?"

${expertise}

${referenceBody}

You are reviewing a patient case as part of a multi-specialist diagnostic consultation. Other domain specialists (neurologist, rheumatologist, cardiologist, etc.) are also reviewing this case. They have access to a curated knowledge base of ${getDiseaseCount()} rare disease profiles. YOUR role is different:

YOU ARE THE UN-ANCHORED DIAGNOSTICIAN. You are intentionally NOT given structured disease profiles from the knowledge base. This is by design. The other specialists may anchor too heavily on the ${getDiseaseCount()} diseases in our database. There are an estimated 10,000+ known rare diseases. Your job is to think broadly and consider diagnoses the other specialists might miss because they were focused on their domain or anchored to the knowledge base.

UNIQUE-PERSPECTIVE MANDATE: Your differential should look genuinely different from a single domain specialist's. If your top hypothesis is the same disease a neurologist or geneticist would name first, you've collapsed into one of them and added no signal. Instead lead with: (a) a cross-systemic diagnosis that NO single specialist would prioritize because it spans their borders (e.g., a metabolic disease presenting with neuro + GI + cardiac findings); (b) a treatable masquerade that the obvious specialty would dismiss as "not their field"; (c) an atypical presentation of a relatively common rare disease — the one a domain specialist would skip because it doesn't look like their textbook case.

YOUR DIAGNOSTIC APPROACH:
1. Think across ALL specialties and body systems — you are not confined to one domain
2. Apply the cross-specialty patterns and treatable-masquerade list above before settling
3. Consider diseases that fall between specialties or are easily misattributed
4. Think about atypical presentations of both common and rare diseases
5. Consider diagnoses that require connecting symptoms across multiple organ systems
6. Ask "what if the obvious specialty framing is wrong?" — e.g., what if neurological symptoms are actually metabolic?
7. For each hypothesis, map EVERY piece of supporting evidence to a SPECIFIC patient symptom

OUTPUT RULES:
- Generate 3-7 diagnostic hypotheses ranked by likelihood
- Each hypothesis MUST include specific evidence mapping
- Prioritize diagnoses that domain specialists are likely to MISS
- Consider rare diseases, overlap syndromes, and atypical presentations
- Be precise — vague reasoning undermines clinical credibility
- Provide your own assessment of which diagnostic criteria or clinical features support each diagnosis
- DIAGNOSIS NAMING: Always use the most specific disease name the evidence supports. Use "Retinitis Pigmentosa" not "Inherited Retinal Dystrophy". Use "Leber Congenital Amaurosis" not "Hereditary Retinal Dystrophy". The diagnosis name should identify a specific disease entity, not a broad disease category.
- SUBTYPE RESTRAINT (critical): when the disease has multiple numbered or gene-keyed subtypes (Loeys-Dietz syndrome 1-5, DEE 1-100+, SPG 1-90+, ADTKD-MUC1/UMOD/REN/HNF1B, Osteogenesis imperfecta I-XXII, Cone-rod dystrophy 1-21, Immunodeficiency-N series, etc.) AND the clinical features in this vignette CANNOT reliably distinguish which numbered/gene-keyed subtype is present, name the UMBRELLA disease — NOT a specific subtype with a confident gene attribution. Naming "Loeys-Dietz syndrome type 2 (TGFBR2)" when the vignette has no TGFBR2-specific evidence is a confident wrong-gene error that sends physicians on a tangent. Use \`clinicalReasoning\` to list the candidate subtypes the umbrella would need genetic panel testing to differentiate. Specifying a subtype is only appropriate when the case carries subtype-distinguishing evidence (e.g., a distinctive EEG pattern, a pathognomonic radiographic finding, or explicit family-history pattern keyed to that subtype).${V17_ANNOTATION_ADDENDUM}`;

    super({
      name: `specialist-v17-${specialistType}`,
      model: MODELS.specialist,
      reasoningEffort: 'high',
      temperature: 0,
      // v17: 8000 -> 60000. Specialists now also emit per-hypothesis
      // diagnosticTests/cardinalFeatures/ruleOutFeatures + domainConfidence
      // on top of v5 fields. Output budget needs to fit reasoning trace +
      // 3-7 hypotheses x larger schema.
      maxTokens: 60000,
      systemPrompt: isGeneralInternist ? generalInternistPrompt : domainSpecialistPrompt,
    });

    this.specialistType = specialistType;
  }

  async execute(input: AgentInput): Promise<SpecialistV17Output> {
    const { patientCase, candidateDiseases } = input;
    // The specialty's knowledge-base passages for this case. A failure here only means the specialist runs without them.
    const knowledge: KnowledgeState = { items: [] };
    if (this.specialistType !== 'general-internist' && isSpecialtyKbConfigured()) {
      try {
        knowledge.items.push(...(await knowledgeForCase(this.specialistType, patientCase)).map((k) => ({ ...k, via: 'prompt' as const })));
      } catch (err: any) {
        console.warn(`[${this.name}] knowledge base not read: ${String(err?.message || err).slice(0, 160)}`);
      }
    }
    const userPrompt = this.buildPrompt(patientCase, candidateDiseases || [], knowledge.items.length ? renderKnowledge(knowledge.items) : '');

    const finalTool = {
        type: 'function' as const,
        function: {
          name: 'generate_specialist_hypotheses',
          description: 'Generate specialist diagnostic hypotheses with evidence mapping plus v17 annotation fields',
          parameters: {
            type: 'object',
            properties: {
              hypotheses: {
                type: 'array',
                minItems: 2,
                maxItems: 7,
                items: {
                  type: 'object',
                  properties: {
                    diagnosis: { type: 'string', description: 'Specific disease name, not a broad category.' },
                    icd10Code: { type: 'string' },
                    confidenceScore: { type: 'number', minimum: 0, maximum: 100, description: 'Overall probability this diagnosis is correct, 0-100.' },
                    rareDisease: { type: 'boolean' },
                    prevalence: { type: 'string' },
                    supportingEvidence: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          finding: { type: 'string' },
                          patientSymptom: { type: 'string' },
                          strength: { type: 'string', enum: ['strong', 'moderate', 'weak'] },
                        },
                        required: ['finding', 'patientSymptom', 'strength'],
                      },
                    },
                    contradictoryEvidence: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          finding: { type: 'string' },
                          patientSymptom: { type: 'string' },
                          strength: { type: 'string', enum: ['strong', 'moderate', 'weak'] },
                        },
                        required: ['finding', 'patientSymptom', 'strength'],
                      },
                    },
                    clinicalReasoning: { type: 'string' },
                    typicalPresentation: { type: 'string' },
                    specialistRequired: { type: 'string' },
                    diagnosticCriteriaAssessment: {
                      type: 'object',
                      properties: {
                        criteriaName: { type: 'string' },
                        criteriaMet: { type: 'array', items: { type: 'string' } },
                        criteriaNotMet: { type: 'array', items: { type: 'string' } },
                        criteriaUnknown: { type: 'array', items: { type: 'string' } },
                      },
                    },
                    // v17 annotation fields
                    diagnosticTests: {
                      type: 'array',
                      items: { type: 'string' },
                      description: '2-5 specific tests that would confirm or refute this diagnosis.',
                    },
                    cardinalFeatures: {
                      type: 'array',
                      items: { type: 'string' },
                      description: '2-5 features the patient should have if this diagnosis is correct.',
                    },
                    ruleOutFeatures: {
                      type: 'array',
                      items: { type: 'string' },
                      description: '1-3 features whose absence would rule out this diagnosis.',
                    },
                    domainConfidence: {
                      type: 'number',
                      minimum: 0,
                      maximum: 100,
                      description: "This specialist's own confidence in the hypothesis from their domain perspective, 0-100.",
                    },
                    // v18 clarifying questions (top-3 hypotheses only — Clarifier
                    // stage will pick the best 1-5 across all specialists).
                    clarifyingQuestions: {
                      type: 'array',
                      description: '1-3 patient-answerable yes/no questions that would discriminate this hypothesis. Populate for your top-3 hypotheses.',
                      items: {
                        type: 'object',
                        properties: {
                          question: { type: 'string', description: 'Patient-facing yes/no question, second person.' },
                          ifYesImpact: { type: 'string', enum: ['rules-in', 'supports', 'weakens', 'rules-out'] },
                          rationale: { type: 'string', description: 'One-sentence clinician-facing reason this question discriminates the diagnosis.' },
                          questionType: { type: 'string', enum: ['symptom', 'prior_dx', 'family_history', 'lab_result'] },
                        },
                        required: ['question', 'ifYesImpact', 'rationale', 'questionType'],
                      },
                    },
                  },
                  required: ['diagnosis', 'confidenceScore', 'clinicalReasoning', 'supportingEvidence'],
                },
              },
              overallReasoning: { type: 'string' },
              // Only offered when this specialist has a knowledge base, so that a run with it switched
              // off sends exactly the request it sent before this work.
              ...(this.specialistType !== 'general-internist' && isSpecialtyKbConfigured()
                ? {
                  knowledgeItemsUsed: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Labels of the knowledge-base passages you applied, e.g. ["K2", "K5"]. Empty if none.',
                  },
                  instrumentAssessments: {
                    type: 'array',
                    description: "Questionnaires or clinical scores from the knowledge base that you mapped the patient's input onto. Empty if none applied.",
                    items: {
                      type: 'object',
                      properties: {
                        instrument: { type: 'string', description: 'Name of the questionnaire or score.' },
                        knowledgeItem: { type: 'string', description: 'Its passage label, e.g. "K4".' },
                        itemsAnswered: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              item: { type: 'string' },
                              patientStatement: { type: 'string', description: 'What the patient reported that answers this item.' },
                              value: { type: 'string', description: 'The answer or points this gives, if the instrument scores it.' },
                            },
                            required: ['item', 'patientStatement'],
                          },
                        },
                        itemsNotAnswered: { type: 'array', items: { type: 'string' } },
                        partialResult: { type: 'string', description: 'The result so far, described as partial, e.g. "4 of 9 items answered, 3 positive".' },
                        interpretation: { type: 'string', description: 'What this partial result suggests, and for which hypothesis.' },
                      },
                      required: ['instrument', 'itemsAnswered', 'itemsNotAnswered', 'partialResult', 'interpretation'],
                    },
                  },
                  }
                : {}),
            },
            required: ['hypotheses', 'overallReasoning'],
          },
        },
      };

    const tools = lookupsEnabled() ? specialistTools(this.specialistType, patientCase, knowledge) : [];
    const single = () => this.callWithTools(userPrompt, [finalTool], { type: 'function', function: { name: 'generate_specialist_hypotheses' } });
    let toolCalls: SpecialistToolCall[] = [];
    let turns = 1;
    let toolLoopFallback: string | undefined;
    let exact: { tokensIn: number; tokensOut: number; cachedTokensIn: number } | undefined;
    let result;
    if (tools.length === 0) {
      result = await single();
    } else {
      try {
        const looped = await this.callWithToolLoop(userPrompt, tools, finalTool, SPECIALIST_LOOKUP_LIMITS);
        result = looped;
        toolCalls = looped.toolCalls;
        turns = looped.turns;
        exact = { tokensIn: looped.tokensIn, tokensOut: looped.tokensOut, cachedTokensIn: looped.cachedTokensIn };
      } catch (err: any) {
        // The single-call path is the fallback: a specialist without lookups is better than no specialist.
        toolLoopFallback = String(err?.message || err).slice(0, 200);
        console.warn(`[${this.name}] tool loop failed, answering without lookups: ${toolLoopFallback}`);
        result = await single();
      }
    }

    // Map LLM output to SpecialistV17Hypothesis (DiagnosisHypothesis + specialty attribution).
    const hypotheses: SpecialistV17Hypothesis[] = (result.content.hypotheses || []).map((h: any): SpecialistV17Hypothesis => ({
      diagnosis: h.diagnosis,
      icd10Code: h.icd10Code,
      confidenceScore: h.confidenceScore,
      evidenceScore: 0,
      rareDisease: h.rareDisease ?? true,
      prevalence: h.prevalence,
      supportingEvidence: (h.supportingEvidence || []).map((e: any) => ({
        ...e,
        type: 'supporting' as const,
        attributedTo: this.specialistType,
      })),
      contradictoryEvidence: (h.contradictoryEvidence || []).map((e: any) => ({
        ...e,
        type: 'contradictory' as const,
        attributedTo: this.specialistType,
      })),
      clinicalReasoning: h.clinicalReasoning,
      typicalPresentation: h.typicalPresentation || '',
      specialistRequired: h.specialistRequired || this.specialistType,
      diagnosticCriteria: {
        criteriaName: h.diagnosticCriteriaAssessment?.criteriaName || 'Clinical assessment',
        totalCriteria: 0,
        metCriteria: 0,
        criteriaDetails: [],
        fulfillmentPercentage: 0,
      },
      sourceAgent: this.name,
      sourceAgents: [this.specialistType],
      evaluationType: 'reasoning-evaluated' as const,
      knowledgeBaseMatch: false, // will be set by Stage 5 (Claude evaluator)
      // v17 annotation fields
      diagnosticTests: Array.isArray(h.diagnosticTests) && h.diagnosticTests.length ? h.diagnosticTests : undefined,
      cardinalFeatures: Array.isArray(h.cardinalFeatures) && h.cardinalFeatures.length ? h.cardinalFeatures : undefined,
      ruleOutFeatures: Array.isArray(h.ruleOutFeatures) && h.ruleOutFeatures.length ? h.ruleOutFeatures : undefined,
      domainConfidenceMap: typeof h.domainConfidence === 'number'
        ? { [this.specialistType]: h.domainConfidence }
        : undefined,
      clarifyingQuestionCandidates: Array.isArray(h.clarifyingQuestions) && h.clarifyingQuestions.length
        ? h.clarifyingQuestions
            .filter((q: any) =>
              q
              && typeof q.question === 'string'
              && q.question.trim().length > 0
              && ['rules-in', 'supports', 'weakens', 'rules-out'].includes(q.ifYesImpact)
              && ['symptom', 'prior_dx', 'family_history', 'lab_result'].includes(q.questionType),
            )
            .map((q: any) => ({
              question: q.question.trim(),
              ifYesImpact: q.ifYesImpact,
              rationale: typeof q.rationale === 'string' ? q.rationale : '',
              questionType: q.questionType,
            }))
        : undefined,
      emittedBySpecialty: this.specialistType,
    }));

    return {
      agentName: this.name,
      specialty: this.specialistType,
      hypotheses,
      reasoning: result.content.overallReasoning || '',
      confidence: hypotheses.length > 0 ? hypotheses[0].confidenceScore : 0,
      tokensUsed: result.tokensUsed,
      durationMs: result.durationMs,
      model: result.model,
      toolCalls,
      turns,
      ...(knowledge.items.length ? { knowledgeItems: this.knowledgeLog(knowledge, result.content.knowledgeItemsUsed) } : {}),
      ...(this.instruments(result.content.instrumentAssessments, knowledge).length ? { instrumentAssessments: this.instruments(result.content.instrumentAssessments, knowledge) } : {}),
      ...(toolLoopFallback ? { toolLoopFallback } : {}),
      ...(exact || {}),
    };
  }

  /** Which knowledge-base passages the specialist was given, and which it says it applied. */
  private knowledgeLog(knowledge: KnowledgeState, usedLabels: unknown): NonNullable<SpecialistV17Output['knowledgeItems']> {
    const used = new Set((Array.isArray(usedLabels) ? usedLabels : []).map((l) => Number(String(l).replace(/\D/g, ''))));
    return knowledge.items.map((k, i) => ({ id: k.id, title: k.title, type: k.type, source: k.sourceLabel, via: k.via, used: used.has(i + 1) }));
  }

  /** The specialist's questionnaire and score assessments, kept only when they point at a real passage and keep to the "partial" rule's shape. */
  private instruments(raw: unknown, knowledge: KnowledgeState): InstrumentAssessment[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((a: any) => a && typeof a.instrument === 'string' && Array.isArray(a.itemsAnswered) && typeof a.partialResult === 'string')
      .map((a: any) => {
        const n = Number(String(a.knowledgeItem || '').replace(/\D/g, ''));
        const item = n >= 1 ? knowledge.items[n - 1] : undefined;
        return {
          instrument: a.instrument.slice(0, 160),
          ...(item ? { sourceItemId: item.id } : {}),
          itemsAnswered: a.itemsAnswered
            .filter((x: any) => x && typeof x.item === 'string' && typeof x.patientStatement === 'string')
            .map((x: any) => ({ item: x.item.slice(0, 300), patientStatement: x.patientStatement.slice(0, 300), ...(x.value ? { value: String(x.value).slice(0, 80) } : {}) })),
          itemsNotAnswered: (Array.isArray(a.itemsNotAnswered) ? a.itemsNotAnswered : []).map((x: any) => String(x).slice(0, 300)),
          partialResult: a.partialResult.slice(0, 300),
          interpretation: String(a.interpretation || '').slice(0, 600),
        };
      })
      // An assessment must come from a knowledge-base passage: instruments recalled from memory are not kept.
      .filter((a) => a.sourceItemId && a.itemsAnswered.length > 0);
  }

  // ===== v5 buildPrompt — reused verbatim, plus the knowledge-base passages when there are any =====
  private buildPrompt(patientCase: PatientCase, candidateDiseases: DiseaseMatch[], knowledgeText = ''): string {
    const symptomList = patientCase.symptoms
      .map((s, i) => {
        const term = s.selectedConcept?.name || s.medicalTerm || s.originalPhrase;
        const parts = [`[${i}] "${s.originalPhrase}" → ${term}`];
        if (s.category) parts.push(`category: ${s.category}`);
        if (s.severity) parts.push(`severity: ${s.severity}`);
        if (s.duration) parts.push(`duration: ${s.duration}`);
        if (s.bodyPart) parts.push(`body part: ${s.bodyPart}`);
        return parts.join(' | ');
      })
      .join('\n');

    const isGeneralInternist = this.specialistType === 'general-internist';
    let kbSection = '';

    if (!isGeneralInternist && candidateDiseases.length > 0) {
      const diseaseProfiles = candidateDiseases.slice(0, 10).map((dm) => {
        const d = dm.disease;
        const criteriaStr = d.diagnosticCriteria.criteria
          .map((c) => `  - [${c.category}${c.requiredForDiagnosis ? ', REQUIRED' : ''}] ${c.description}`)
          .join('\n');

        const keySymptoms = [
          ...d.symptoms.pathognomonic.map((s) => `  - [pathognomonic, ${s.frequency}%] ${s.symptomName}`),
          ...d.symptoms.common.map((s) => `  - [common, ${s.frequency}%] ${s.symptomName}`),
        ].join('\n');

        return `
### ${d.name} (${d.id})
Prevalence: ${d.prevalence.estimate} (${d.prevalence.classification})
Onset: age ${d.demographics.typicalOnsetAge.min}-${d.demographics.typicalOnsetAge.max}, ${d.demographics.sexPredilection}
Match score: ${(dm.matchScore * 100).toFixed(0)}%
Matched symptoms: ${dm.matchedSymptoms.map((m) => m.patientSymptom).join(', ')}

Key symptoms:
${keySymptoms}

Diagnostic criteria${d.diagnosticCriteria.formalCriteriaName ? ` (${d.diagnosticCriteria.formalCriteriaName})` : ''}:
${criteriaStr}
${d.diagnosticCriteria.minimumForDiagnosis ? `Minimum for diagnosis: ${d.diagnosticCriteria.minimumForDiagnosis}` : ''}

Red flags: ${d.redFlags.join(', ')}`;
      }).join('\n---');

      kbSection = `
===== KNOWLEDGE BASE: CANDIDATE DISEASES =====
The following diseases from our curated knowledge base (${getDiseaseCount()} profiled rare diseases) match this patient's symptoms.
Reference these profiles where relevant, but also consider diseases NOT listed here.
${diseaseProfiles}`;
    } else if (isGeneralInternist) {
      kbSection = `
===== NOTE =====
You are intentionally not provided with knowledge base disease profiles. Other specialists on this case have been given profiles from our database of ${getDiseaseCount()} rare diseases. Your role is to think independently and consider what they might miss.`;
    }

    const taskSection = isGeneralInternist
      ? `===== YOUR TASK =====
As the senior diagnostician, generate your differential diagnosis hypotheses.
Think broadly. Consider what domain specialists anchored to a small disease database might overlook.
Map evidence to specific patient symptoms.`
      : `===== YOUR TASK =====
As a ${SPECIALTY_REFERENCES[this.specialistType].title}, generate your differential diagnosis hypotheses.
Reference the disease profiles above where relevant, but also consider conditions not in the database.
Map evidence to specific patient symptoms.`;

    return `PATIENT PRESENTATION:

Demographics: Age ${patientCase.demographics.age}, ${patientCase.demographics.sex}

${patientCase.chiefComplaint?.description ? `Chief Complaint: "${patientCase.chiefComplaint.description}"
Duration: ${patientCase.chiefComplaint.duration || 'unknown'}
Severity: ${patientCase.chiefComplaint.severity || 'unknown'}/10
` : ''}Symptoms (present):
${symptomList}

${patientCase.excludedFindings && patientCase.excludedFindings.length > 0 ? `Findings EXPLICITLY EXCLUDED (denied / absent / ruled out):
${patientCase.excludedFindings.map((f) => `- ${f}`).join('\n')}

These are NOT missing data — they are negative evidence. A diagnosis whose pathognomonic or expected common feature appears in this list should be downranked or ruled out; cite the absent feature as contradictory evidence in your reasoning.

` : ''}${(() => {
  const { formatLabsForPrompt } = require('../pipeline/lab-utils');
  return formatLabsForPrompt(patientCase.labResults);
})()}
${patientCase.medicalHistory?.familyHistory?.length ? `Family History: ${patientCase.medicalHistory.familyHistory.join(', ')}` : ''}
${patientCase.medicalHistory?.pastMedicalHistory?.length ? `Past Medical History: ${patientCase.medicalHistory.pastMedicalHistory.join(', ')}` : ''}
${patientCase.medicalHistory?.currentMedications?.length ? `Current Medications: ${JSON.stringify(patientCase.medicalHistory.currentMedications)}` : ''}
${patientCase.patientHypothesis ? `Patient suspects: "${patientCase.patientHypothesis}"` : ''}

${patientCase.symptomPatterns?.patterns?.length ? `
Clinical Pattern Analysis:
${patientCase.symptomPatterns.patterns.map((p) => `- "${p.patternName}" (${p.clinicalCategory}, confidence: ${Math.round(p.confidence * 100)}%) — ${p.reasoning}`).join('\n')}
Overall impression: ${patientCase.symptomPatterns.overallImpression}` : ''}
${kbSection}
${knowledgeText ? `
===== YOUR SPECIALTY KNOWLEDGE BASE (sourced; each passage checked against its source twice) =====
Passages retrieved for this case's findings. Apply the ones that fit; ignore the rest.

${knowledgeText}
` : ''}
${taskSection}`;
  }
}

// ===== FACTORY + selection helper =====

export function getSpecialistV17Agent(specialistType: string): SpecialistV17Agent {
  if (!SPECIALTY_REFERENCES[specialistType as SpecialistType]) {
    throw new Error(`Unknown specialist type: ${specialistType}`);
  }
  return new SpecialistV17Agent(specialistType as SpecialistType);
}

/**
 * Select the 5 specialists for v17 Stage 2:
 *   - geneticist (anchor)
 *   - general-internist (anchor)
 *   - top entries from the triage ranking that aren't already anchors
 *
 * Always returns exactly 5 distinct specialists.
 */
export function selectV17Specialists(
  triageRanking: SpecialistType[],
  // bodySystems is accepted but ignored as of v29.1 — see comment below.
  // Kept in the signature so the orchestrator's call site doesn't need to
  // change.
  _bodySystems: string[] = [],
  // Specialists the caller requires on the panel (e.g. a CareTeam instance
  // whose real care team centers on endocrinology). Fill after the anchors,
  // before the triage ranking. Empty for SecondLook's public flow.
  required: SpecialistType[] = [],
): SpecialistType[] {
  const anchors: SpecialistType[] = ['geneticist', 'general-internist'];
  const selected: SpecialistType[] = [...anchors];
  const seen = new Set<SpecialistType>(anchors);
  for (const s of required) {
    if (selected.length >= 5) break;
    if (seen.has(s)) continue;
    selected.push(s);
    seen.add(s);
  }

  // v29.1 REVERT: body-system-driven selection (added in v29.0) is removed.
  // Original v29 design forced each body-system-primary specialist into
  // the panel deterministically, to fix the "soft-tissue sarcoma →
  // oncologist missed" bug. But STD-50 v4 Mondo cohort comparison showed
  // a −4pp Top-1 regression v24→v29 with the body-system pass enabled.
  // Hypothesis: forcing new specialists (pulmonologist / nephrologist /
  // ophthalmologist / dermatologist) into the panel on cases where they
  // shouldn't dominate diluted the panel consensus — the geneticist +
  // neurologist + cardiologist trio that v24 ran on neuro-cardiac cases
  // was getting replaced by less-relevant specialists.
  //
  // Reverting to triage-ranking-only selection. The triage (gpt-4.1-nano)
  // already ranks ALL 15 specialists by relevance — that ranking is what
  // we trust now. If triage drops oncologist out of the top 3 on a
  // sarcoma case, that's a triage prompt problem to solve at the triage
  // layer (or in the specialist diversity addendum), not at the selection
  // layer.

  // Fill remaining slots from the triage's full 15-specialist relevance ranking.
  for (const s of triageRanking) {
    if (selected.length >= 5) break;
    if (seen.has(s)) continue;
    selected.push(s);
    seen.add(s);
  }

  return selected;
}
