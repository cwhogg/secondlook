# SecondLook

AI-powered rare disease diagnostic tool. Patients input symptoms through a multi-step form, and a multi-agent AI pipeline generates differential diagnoses grounded in a curated knowledge base of ~9,300 rare diseases (use `getDiseaseCount()` for the live number).

## Tech Stack

- **Framework**: Next.js 14 (App Router) + React 19 + TypeScript
- **Styling**: Tailwind CSS + Radix UI (shadcn/ui)
- **AI**: OpenAI API and Anthropic API. Every model id lives in `lib/models.ts` — change models there, never inline. Currently: o3 (specialists, critic), gpt-5.4-mini (symptom parsing, triage, report), gpt-4.1 (document/photo reading, integrative specialists), Claude Opus 5.5 (evaluator, synthesizer, finalizer, common-explanations review, integrative synthesis), Claude Sonnet 5.5 (broadener, narrative merger, clarifier, test harness)
- **Content**: MDX blog/FAQ system with gray-matter frontmatter
- **Validation**: Zod
- **Deployment**: Vercel

### AI Provider Separation (v17+ — per-stage instead of per-flow)

As of v17 (2026-05-31), the analysis flow uses both providers per-stage rather than the per-flow split that defined v5–v16. The testing framework remains Anthropic-only.

- **Analysis flow (mixed)**: triage + specialists + o3 critic use OpenAI; Claude evaluator + Claude synth (existing `ClaudeSynthAgent`) + Claude finalizer use Anthropic. Symptom/medication parsing remains OpenAI.
- **Testing framework (Anthropic only)**: `admin/generate-patient`, `admin/grade-test`, `admin/grade-test-tiered`. Unchanged.

**Rule:** keep the testing framework strictly Anthropic so testing activity cannot exhaust the OpenAI analysis quota. Inside the analysis flow, provider choice per stage is driven by which model fits the role (Claude for eval/synth/finalize per v17 architecture decision; o3 for specialists/critique).

Pre-v17 rule for reference: "Never mix providers" — formally relaxed by user decision on 2026-05-31. See `docs/v17-architecture.md` and `~/.claude/projects/-Users-cwhogg-SecondLook/memory/MEMORY.md`.

## Project Structure

```
app/
  page.tsx                    # Homepage
  step-1/page.tsx             # Basics — age (years, or months/weeks under 1) + biological sex
  step-2/page.tsx             # Your history — narrative or document upload + onset + severity
  step-3/page.tsx             # Documents — labs, photos, PDFs (optional)
  step-4/page.tsx             # Review — extracted symptoms, optional clarifications, integrative opt-in
  step-5/page.tsx             # Submit — consent
  analysis/page.tsx           # Waiting screen; reuses the Review parse; resumes an in-flight run
  results/analysis/page.tsx   # Ranked diagnoses (+ common-explanations block when the gate passes)
  results/refine/page.tsx     # 1–5 yes/no clarifying questions → re-rank
  results/next-steps/page.tsx # Tests, specialists, actions, urgent-care signs
  results/print/page.tsx      # Final report + PDF
  results/integrative/        # Integrative report viewer
  admin/                      # runs, sessions, testing, eval, feedback (cookie-gated by middleware)
  blog/                       # Blog index + [slug] pages
  api/
    analyze-patient/          # V1 API (single-call, legacy; nothing calls it)
    analyze-patient-v2/       # V2 pipeline with SSE; survives client disconnect
    refine-diagnosis/         # Re-rank from clarifying answers; saves the refinement onto the run
    analyze-integrative-v1/   # Integrative pipeline
    get-analysis/             # Resume polling by requestId
    parse-symptoms/           # Narrative → symptoms + findings reported absent
    extract-document/ extract-labs/ extract-symptom-photo/
    umls-search/ consent/ feedback/ session-track/ generate-pdf/ generate-integrative-pdf/
    admin/                    # All admin APIs call requireAdmin()

lib/
  models.ts                   # Every model id + request-shape rules
  age.ts                      # composeAge / ageInYears / ageShort — age is a string ("34", "6 weeks")
  types/                      # index.ts, knowledge-base.ts, admin.ts, pipeline.ts, integrative.ts
  agents/
    base-agent.ts             # OpenAI calling logic (BaseAgent)
    triage-agent.ts           # Body systems + specialist ranking
    specialist-v17.ts         # The live specialists (5 per run)
    specialty-reference/      # Per-specialty reference content + KB rerank
    diagnosis-canonicalizer.ts dedup-normalizer.ts broaden-differential.ts
    claude-evaluator.ts       # Uses prompt + helpers from evidence-evaluator.ts
    claude-synthesizer.ts     # Uses prompt + helpers from synthesizer.ts
    o3-critic.ts claude-finalizer.ts narrative-merger.ts clarifier.ts report-generator.ts
    common-explanations.ts    # Separate common-conditions track (never alters the ranking)
    integrative-specialists.ts integrative-synth.ts
  knowledge/
    diseases/                 # One JSON profile per disease
    index.ts retrieval.ts validation.ts embeddings.ts
  pipeline/
    orchestrator.ts           # Stage coordinator
    common-gate.ts            # Display rule for common explanations (+ common-gate.test.ts)
    budget.ts family-expansion.ts lab-utils.ts llm-call-log.ts
    integrative-orchestrator.ts
  admin/                      # prod-runs.ts (saved runs, requireAdmin), sessions.ts, feedback.ts, consent-log.ts
  llm-retry.ts                # fetchWithResilience — timeout + retry for every provider call
  umls-search.ts env.ts content.ts markdown.ts utils.ts

components/
  ui/                         # shadcn/ui components
  common-explanations-card.tsx
  analysis-loading.tsx unified-file-upload.tsx feedback-button.tsx feedback-modal.tsx
  (other form + layout components)

content/                      # blog/, faq/, comparison/, landing-page/
docs/
  secondlook-overview.html          # Living pipeline reference — update on every structural change
  current-pipeline-and-journey.html # Journey + pipeline map, improvement proposals, build plan (Dec 2026). Local only, not committed: it discusses real visitor cases
```

Intake localStorage keys do not match the step URLs: `step1Data`, `step2Data`, `step3Data`, then `step5Data` (Review, at /step-4) and `step6Data` (consent, at /step-5).

## Diagnostic Pipeline (V2)

`/api/analyze-patient-v2` runs `lib/pipeline/orchestrator.ts` (pipelineVersion 30.2.0). Stages run in this order; the five specialists run concurrently, and the common-explanations review runs alongside stages 10–11.

| # | Stage | Model role (`lib/models.ts`) | Purpose | On failure |
|---|-------|------------------------------|---------|------------|
| pre | Parse symptoms + UMLS mapping | parseSymptoms | Narrative → symptoms and findings reported absent. Runs on the Review step; the waiting screen reuses it unless a clarification was added | run stops |
| 0 | Lab-derived symptoms | code | Abnormal lab values become symptoms | — |
| 1 | Triage + KB retrieval | triage | Body systems, ranking of 15 specialist types, top-75 KB candidates (Upstash Vector when configured) | run fails |
| 2 | Panel selection | code | Always 5: geneticist + general-internist + top 3 from triage | — |
| 3 | Specialists ×5 (parallel) | specialist | Hypotheses with evidence, tests, clarifying-question candidates. Internist sees no KB profiles | failed specialist dropped |
| 4 | Canonicalize → dedup → broaden → KB attach | code + broadener | Standard names, merged duplicates, 2–4 extra rare candidates, criteria attached | broadener skipped |
| 5 | Evidence evaluation | claudeEvaluator | Criteria-grounded scores where a KB profile exists, reasoning-evaluated otherwise | run fails |
| 6 | Synthesis | claudeSynth | First full ranking, consensus, gaps, ruled-out common conditions | run fails |
| 7 | Critique | critic | Challenge to the ranking | skipped |
| 8 | Family enrichment | code | Differentiating test for up to 2 disease families | — |
| 9 | Finalize | claudeFinalizer | Applies critique, settles top 10. Skipped if the critique failed | synthesis ranking stands |
| 10 | Narrative merge, low-confidence flag, clarifier ‖ Common-explanations review | narrative, code, clarifier ‖ commonReviewer | Unified reasoning text, banner flag, 1–5 yes/no questions ‖ head-to-head review of common conditions against the final ranking | each skipped |
| 11 | Report | report | Recommended tests, next steps, gaps, overall assessment | run fails |
| 12 | Assemble | code | Family variants appended, common-explanations gate applied, run saved (90 days) | — |

Key innovation: **Evidence scores are grounded in diagnostic criteria fulfillment**, not LLM self-assessed confidence.

### Common explanations (separate track)

The ranking stages are told to consider rare and complex conditions only. `lib/agents/common-explanations.ts` asks one head-to-head question, in one call, once the ranking is final: what is the chance that the main explanation is each common candidate, the first-ranked condition, another ranked condition, or neither? The answers are rescaled to **add up to exactly 100**. **It never enters, reorders or rescores `differentialDiagnoses`**, so benchmark results for the ranking are unaffected by construction — keep it that way.

`lib/pipeline/common-gate.ts` decides what a visitor sees. Rule ("common leads", chosen by the user 2026-12-05): a common block is shown only when "a common condition" is the most likely of the three outcomes — ahead of the whole ranked list **and** ahead of "neither". There is no fixed numeric cutoff. Listed conditions must each be more likely than the first-ranked condition; at most three. Otherwise `commonExplanations` is absent and nothing renders. The whole review is kept in `pipelineMetadata.commonReview` for the admin run view. The refine route runs the review again against the refined ranking.

Two rules that must hold:
- **Never compare the review's numbers with `evidenceScore`.** Evidence scores measure criteria fulfilment for one disease at a time; they are not probabilities and do not add up to anything.
- **Never show the review's numbers to visitors.** The card says in words that a common condition is more likely; do not add percentages.

Measured 2026-12-05 on 44 benchmark cases with known rare answers, two reviews each: a block would have shown in 0 of 86 reviews. The other direction (cases whose answer really is common) has one test case only.

### Low-confidence flag

After finalization the orchestrator sets `lowConfidenceWarning` when all top-5 scores are < 40, consensus is weak/divergent, or reliability is low. It only drives a banner on the results page; nothing is injected into prompts.

### Report scope

The report generator and narrative merger have no literature or database access. Their prompts forbid answering a visitor's direct questions about prognosis, treatment or named gene variants, and forbid presenting recalled literature as fact. Those questions are listed for the visitor's specialist instead. Do not loosen this without adding real source lookup.

### Specialist Agents

`lib/agents/specialist-v17.ts`, one class parameterised by specialty. 15 specialty references exist in `lib/agents/specialty-reference/` (neurologist, rheumatologist, cardiologist, immunologist, endocrinologist, gastroenterologist, geneticist, hematologist, psychiatrist, oncologist, pulmonologist, nephrologist, ophthalmologist, dermatologist, general-internist). Each run uses exactly five: geneticist and general-internist always, plus the three highest-ranked by triage. The general-internist receives no KB profiles (un-anchored counterweight).

## Knowledge Base

Disease profiles in `lib/knowledge/diseases/*.json` follow the `DiseaseProfile` schema:
- Diagnostic criteria (formal where they exist, with major/minor classification)
- Symptom tiers: pathognomonic (>90%), common (>50%), occasional (10-50%), rare (<10%)
- Each symptom has frequency percentages and body system classification
- Prevalence, demographics, differential diagnoses, red flags

The retrieval engine (`lib/knowledge/retrieval.ts`) uses multi-factor matching:
symptom overlap (weighted by tier) + body system overlap + demographic fit + prevalence prior.

Use `getDiseaseCount()` from `lib/knowledge/index.ts` for dynamic counts in prompts — never hardcode the number.

## Testing Framework

The `/testing` page provides an automated test harness:
1. **Generate** — LLM creates a synthetic patient case with ground truth diagnosis
2. **Run Pipeline** — Full V2 pipeline analyzes the generated case
3. **Grade** — LLM grades the pipeline output against ground truth

All three steps chain automatically via "Run New Test". Difficulty levels (1-5) are multi-dimensional, not purely prevalence-driven. Grading uses a 7-tier rubric with partial credit for correct disease category/organ system even when the exact diagnosis is missed.

## Development

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm build        # Production build
pnpm lint         # ESLint
node --test --experimental-strip-types lib/pipeline/common-gate.test.ts   # gate rules
```

## Environment Variables

```
OPENAI_API_KEY=    # Required — OpenAI API key
UMLS_API_KEY=      # Required for symptom validation — get from https://uts.nlm.nih.gov/uts/
```

See `.env.example` for all options.

## Working Principles

- **Verify before done**: Always run `pnpm build` after non-trivial changes. Never consider a task complete without proving it works.
- **Fix bugs autonomously**: When given a bug report, investigate root cause and fix it. Don't ask what to do — look at logs, errors, and code, then resolve.
- **Simplicity first**: Make every change as simple as possible. Minimal code impact. Find root causes — no temporary fixes or workarounds.
- **Minimal blast radius**: Changes should only touch what's necessary. Don't refactor surrounding code, add speculative features, or "improve" things that weren't asked for.
- **Plan for complex tasks**: For changes touching 3+ files or involving architectural decisions, use plan mode first. If something goes sideways mid-implementation, stop and re-plan rather than pushing through.
- **Challenge your own work**: Before presenting a fix, ask "is there a more elegant way?" For simple fixes, skip this — don't over-engineer.
- **Generalize, never specialize**: When fixing bugs or improving accuracy, never solve a problem specifically for one disease or disease group. All fixes must be general-purpose improvements to the pipeline, retrieval, or scoring logic that benefit all diseases equally.
- **Neutral analysis**: When comparing test results across versions or evaluating changes, be neutral, balanced, and analytical. Report numbers without spin. Don't frame regressions as improvements, don't cherry-pick favorable metrics, and don't editorialize with optimistic language. Let the data speak — if results are worse, say so plainly. Small sample sizes should be noted as a limitation, not used to justify conclusions in either direction.
- **Total honesty and objectivity**: Always be completely honest and objective. Never tell me what I want to hear. If a change made things worse, say so directly. If results are inconclusive, say that. Never sugarcoat, hedge to avoid delivering bad news, or selectively present information to paint a rosier picture. I need accurate information to make good decisions.

## Conventions

- **Types**: All shared types live in `lib/types/`. Don't define inline types for API responses.
- **Agents**: OpenAI agents extend `BaseAgent` (`callWithTools()` for structured output, `callPlain()` for JSON mode). Claude stages call `callAnthropic()` from `lib/anthropic.ts`. Every provider call goes through `fetchWithResilience` — no bare `fetch` to a model API.
- **Age**: a string — whole years as a bare number ("34"), under one year with its unit ("6 weeks"). Use `lib/age.ts` helpers; never `parseInt(age)` or `${age}yo` directly.
- **Admin APIs**: every route under `app/api/admin/` starts with `requireAdmin(request)`.
- **Disease profiles**: One JSON file per disease in `lib/knowledge/diseases/`. Must pass Zod validation in `lib/knowledge/validation.ts`.
- **Content**: Markdown in `content/{type}/` with YAML frontmatter. Status must be `published` to appear on site.
- **Components**: shadcn/ui components in `components/ui/`. Custom components at `components/` root.
- **API routes**: Use Zod for input validation. Return `requestId` in all responses.
- **UMLS mapping**: Use `searchUMLSWithFallbacks()` from `lib/umls-search.ts` — never write inline UMLS search logic.

## Important Notes

- The V1 analysis endpoint (`/api/analyze-patient`) is a single GPT-4o call — kept as fallback; nothing calls it
- The V2 pipeline streams progress via SSE (Server-Sent Events)
- Per-analysis budget cap is $25, hard-coded in `app/api/analyze-patient-v2/route.ts` (`new DiagnosticPipeline(2500)`); `ANALYSIS_BUDGET_CENTS` in `lib/env.ts` is not read by that route. A typical run costs under $2
- Intake data lives in `localStorage`/`sessionStorage` until submission. Each completed run (case + report) is saved server-side for 90 days in Upstash (`pr:<id>`), as the privacy policy states; refinements are saved onto the same record
- Disease profile `confidenceInData` field tracks whether data has been human-reviewed
- General-internist is always included in specialist panel and receives no KB profiles (un-anchored counterweight)
- Geneticist is always included in specialist panel (rare diseases are disproportionately genetic in origin)
- Evidence evaluator uses two-track scoring: KB diseases against structured criteria, non-KB via clinical reasoning quality
