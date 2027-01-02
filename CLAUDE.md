# SecondLook

AI-powered rare disease diagnostic tool. Patients input symptoms through a multi-step form, and a multi-agent AI pipeline generates differential diagnoses grounded in a curated knowledge base of ~9,300 rare diseases (use `getDiseaseCount()` for the live number).

## Tech Stack

- **Framework**: Next.js 14 (App Router) + React 19 + TypeScript
- **Styling**: Tailwind CSS + Radix UI (shadcn/ui)
- **AI**: OpenAI API and Anthropic API. Every model id lives in `lib/models.ts` — change models there, never inline. Currently: gpt-6.3-astra (specialists, critic; o3 until OpenAI shut it down on 2026-12-11, swapped without a benchmark because none was possible), gpt-5.4-mini (symptom parsing, triage, report, integrative specialists), gpt-6-luna with reasoning off (document/photo reading), Claude Opus 5.5 (evaluator, synthesizer, finalizer, common-explanations review, integrative synthesis), Claude Sonnet 5.5 (broadener, narrative merger, clarifier, test harness, assistant planner). The assistant writes with Claude Opus 5.5 and is checked by gpt-6.2-sol. gpt-4.1 was replaced in all three roles on 2026-12-24, ahead of its shutdown on 2027-01-14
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
  page.tsx                    # Homepage. The hero is a story box (components/marketing/hero-story-box.tsx) that starts the interview, beside a short film of an example case (components/marketing/hero-video.tsx)
  start/page.tsx              # The interview intake (see "Interview intake" below)
  start/review/page.tsx       # "What we understood": coded findings, corrections, the full consent, then /analysis
  step-1 … step-5/            # The old five-step form. Unreachable since 2026-12-31: next.config.mjs forwards each address to /start. Kept in case the form is brought back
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
    intake-check/             # Review step: is there a test report whose results cannot be read? (advice only)
    extract-document/ extract-labs/ extract-symptom-photo/
    umls-search/ consent/ feedback/ session-track/ generate-pdf/ generate-integrative-pdf/
    admin/                    # Admin APIs call requireAdmin() (exceptions listed under Conventions)

lib/
  models.ts                   # Every model id + request-shape rules
  age.ts                      # composeAge / ageInYears / ageShort — age is a string ("34", "6 weeks")
  types/                      # index.ts, knowledge-base.ts, admin.ts, pipeline.ts, integrative.ts
  agents/
    base-agent.ts             # OpenAI calling logic (BaseAgent)
    triage-agent.ts           # Body systems + specialist ranking
    specialist-v17.ts         # The live specialists (5 per run)
    specialist-tools.ts       # Lookups a specialist may make (disease profiles, specialty knowledge base, literature)
    lookup-guard.ts           # Code check on every outside search a specialist writes (+ lookup-guard.test.ts)
    specialty-reference/      # Per-specialty reference content + KB rerank
    diagnosis-canonicalizer.ts dedup-normalizer.ts broaden-differential.ts
    claude-evaluator.ts       # Uses prompt + helpers from evidence-evaluator.ts
    claude-synthesizer.ts     # Uses prompt + helpers from synthesizer.ts
    o3-critic.ts claude-finalizer.ts narrative-merger.ts clarifier.ts report-generator.ts
    common-explanations.ts    # Separate common-conditions track (never alters the ranking)
    integrative-specialists.ts integrative-synth.ts
  knowledge/
    diseases/                 # One JSON profile per disease
    specialty/                # Specialty knowledge bases: schema, statement checks, run-time retrieval
    catalogue.ts              # Finding a profile by OMIM number, gene or subtype name (+ catalogue.test.ts)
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

`/api/analyze-patient-v2` runs `lib/pipeline/orchestrator.ts` (pipelineVersion 31.1.0, on `main` and the live site since 2026-12-25: specialists can look things up and read a specialty knowledge base (31.0.0, live since 2026-12-24), and the disease profiles carry catalogue names, numbers and genes, see Knowledge Base. A run with `SPECIALIST_LOOKUPS=off` and `SPECIALTY_KB=off` is labelled 30.5.0, which is 30.3.1 with the specialists and critic on gpt-6.3-astra after o3's shutdown, plus the catalogue names). Stages run in this order; the five specialists run concurrently, and the common-explanations review runs alongside stages 10–11.

| # | Stage | Model role (`lib/models.ts`) | Purpose | On failure |
|---|-------|------------------------------|---------|------------|
| pre | Parse symptoms + UMLS mapping | parseSymptoms | Narrative → symptoms and findings reported absent. Runs on the Review step; the waiting screen reuses it unless a clarification was added | run stops |
| 0 | Lab-derived symptoms | code | Abnormal lab values become symptoms | — |
| 1 | Triage + KB retrieval | triage | Body systems, ranking of 15 specialist types, top-75 KB candidates (Upstash Vector when configured) | run fails |
| 2 | Panel selection | code | Always 5: geneticist + general-internist + top 3 from triage | — |
| 3 | Specialists ×5 (parallel) | specialist | Hypotheses with evidence, tests, clarifying-question candidates. Four of the five may look things up over several turns and are given passages from their specialty knowledge base. Internist sees no KB profiles, has no lookups and no knowledge base | lookups fail → that specialist answers in one call; failed specialist dropped; run fails if all five fail |
| 4 | Canonicalize → dedup → broaden → KB attach | code + broadener | Standard names, merged duplicates, 2–4 extra rare candidates, criteria attached | broadener skipped |
| 5 | Evidence evaluation | claudeEvaluator | Criteria-grounded scores where a KB profile exists, reasoning-evaluated otherwise | run fails |
| 6 | Synthesis | claudeSynth | First full ranking, consensus, gaps, ruled-out common conditions | run fails |
| 7 | Critique | critic | Challenge to the ranking | skipped |
| 8 | Family enrichment | code | Differentiating test for up to 2 disease families | — |
| 9 | Finalize | claudeFinalizer | Applies critique, settles top 10. Skipped if the critique failed | synthesis ranking stands |
| 10 | Narrative merge, low-confidence flag, clarifier ‖ Common-explanations review ‖ Sourced findings | narrative, code, clarifier ‖ commonReviewer ‖ assistantPlanner/Writer/Checker | Unified reasoning text, banner flag, 1–5 yes/no questions ‖ head-to-head review of common conditions against the final ranking ‖ what looked-up sources say about a named variant and the first-ranked condition | each skipped |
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

## Interview intake (replaced the five-step form on 2026-12-31; not yet evaluated)

A visitor writes a sentence or two, answers a few instant questions while five AI specialists are chosen, then answers up to two rounds of five questions written by those specialists. Documents are optional at any point and asked for once at the end. Everything said is then written up as one history and handed to the existing intake keys, so **the analysis is unchanged**. Plan and the owner's decisions: `docs/interview-build-plan.html`; choices made during the build: `docs/interview-build-decisions.md`.

- **Code**: `lib/interview/` (types, `red-flags`, `rules`, `compile`, `labels`, `store`, `agents`, `engine`, `http`, `client`; tests in `interview.test.ts`), routes under `app/api/interview/`, screens in `app/start/` and `components/interview/`, admin view at `/admin/interviews`.
- **Flow**: `start` (records the first, light agreement; no model call) → `[id]/first-read` (the opening words are read with a fast model while the age and sex question is on screen; kept under its own key) → `[id]/panel` (uses that read, or makes it; then the existing `TriageAgent` as it is → five specialists. Streamed: the five names are sent the moment the ranking exists, before the reference look-up inside triage finishes, through a subclass in `lib/interview/engine.ts` that leaves `triage-agent.ts` untouched) → `[id]/round` (server-sent events; each specialist takes one turn in parallel, a selector keeps five questions) → `[id]/answer` → `[id]/finish` (writes the history; returns values for `step1Data`…`step5Data`) → `/start/review` (existing `/api/parse-symptoms` and `/api/umls-search`, unchanged) → `/analysis`.
- **Why a written history**: `/api/analyze-patient-v2` drops `confirmedFindings`, and triage and the specialists never read it. An answer counts only if it is in `chiefComplaint.description`, so each yes/no question carries a first-person sentence for "yes" and for "no" and those go into the history. Making confirmed findings work is a noted future fix and needs a benchmark run.
- **The interview specialists are not the analysis specialists.** `InterviewSpecialistAgent` (`lib/interview/agents.ts`) has its own brief on the same specialty references: what it is considering, up to three questions, a document it would like, whether it has enough. No look-ups. `lib/agents/specialist-v17.ts` is untouched.
- **Rules**: at most two rounds of five; a second round runs unless most specialists say they have enough; "Show my result now" ends it at any point (`lib/interview/rules.ts`).
- **Urgent signs** (`lib/interview/red-flags.ts`): six fixed categories with fixed advice, triggered by a tagged question answered "yes" or by fixed patterns in typed text; each shown once. No model writes the advice.
- **Consent is in two stages** (owner, 2026-12-31): a line under the first box ("By pressing Start my case, or adding documents, you agree…", recorded with method `button`), then the existing tick-box consent on `/start/review` before the analysis.
- **What the browser is told**: the questions kept, each specialist's state, and its leading possibilities (switch: `INTERVIEW_POSSIBILITIES=off`). A specialist's full reply stays in the record.
- **Storage**: `iv:<id>` for 90 days including abandoned interviews; `ivdev:<id>` for one day outside production. Limits: 8 starts per address per hour; 4 panel choices and 4 rounds per interview per hour.
- **Measured 2026-12-31 on three made-up patients**: panel choice 6–16 s, each round 9–12 s, about 22k tokens per round. `scripts/interview-sim/run.mjs` replays this against a dev server (spends a few cents).
- **Not measured**: whether a history gathered by interview gives the analysis as good a start as a full written one. The published accuracy figures describe the analysis given full case descriptions.
- **Copy rules** (owner): always "AI specialists" / "your AI neurologist"; plain and professional; "you can leave this page", never "close"; every state shown on a waiting screen is a real one.
- **The strip above the opening questions** (owner, 2027-01-01): the panel choice uses the age and sex (the triage prompt takes them), so it cannot start before that question is answered. Until then the strip shows no empty places, only a line saying when the five are chosen; the places appear once the choice is under way and the names fill in as they arrive.
- **Between rounds** (owner, 2027-01-01: the screen moved on by itself and went by too fast to read): the screen shows the panel working, then the panel finished, and the finished state stays until the visitor presses Continue. Each row says what that AI specialist is looking at (`focus`) and considering, and how many of its questions were kept; while a later round is prepared it shows what each was considering before. Nothing is timed. The first review gets the same screen, including when it finished while the opening questions were still being answered. A round that comes back with no questions is shown as "have what they need" and leads to the documents step. When the five names arrive while the strip above the opening questions is on screen, they take their places one at a time (`PanelStrip`).

#### Question rules: v1 and v2

An interview runs under one of two sets of question rules, fixed at its start (`InterviewRecord.mode`, `lib/interview/rules.ts`):

- **v1** (the default): two rounds of up to five questions; the selector model alone decides.
- **v2**: the same fact is never asked twice (checked in code, not left to the model); each round keeps two places for questions that can rule IN a rare condition and two for the basic facts of the main symptoms; from round 2 each AI specialist sees the whole panel's leading possibilities and asks rule-in and rule-out questions about them; up to seven questions in rounds 1 and 2, and a third round of up to five only when the panel still needs it.

`INTERVIEW_QUESTIONS` chooses: unset = v1 for everyone, `v2` = v2 for everyone, `split` = half and half at random per interview. Outside production a caller may ask for one by name (`mode` in the start request); the simulator does, with `--mode v2`. `scripts/interview-sim/cases.mjs` has the case these rules were built on (`attr`); `--terse` makes the simulated patient tap answers without typing, as most visitors do.

v2 is longer (about 19 questions against 10). Do not make it the default without looking at completion as well as results.

## Analysis waiting screen

`components/analysis-progress.tsx` (replaced `analysis-loading.tsx`, which is left unused). Built only from the progress the analysis reports: stages in plain words, each AI specialist's state and how many references it checked, its leading possibilities when it finishes, the ranking while a separate AI double-checks it, and whole-minute time left from `lib/results/stage-timing.ts` (medians measured from 40 runs). Two reporting-only additions in `lib/pipeline/orchestrator.ts` feed it: `top` on `specialist-done` and the ranking on the double-check's `synthesis` message. Possibilities are labelled as not a diagnosis. Nothing is asked of the visitor during the wait.

### Test runs in admin

`isTestRun` (`lib/admin/prod-runs.ts`): a run saved by a benchmark batch or a non-production copy of the site (`test: true`), from this computer's own address, or from an address in `EXCLUDED_IPS`. Test runs are left out of `/admin/runs` (a link shows them) and of the `/api/export` figures.

## Accounts (optional login)

Built 2026-12-06 on `feature/accounts` as step 1 of the larger update (step 2 is the health assistant). A visitor can create a login — email + password only — to keep their intake answers and reports, or see the result without one. Decisions are the owner's: login optional with a small "See result without saving" link; one adult per account (a parent enters a child's case under their own login); accounts idle for 12 months are deleted after an emailed notice; email goes through Resend.

- `lib/accounts/` — `store.ts` (Upstash keys `acct:`, `asess:`, `areset:`, `claim:`, `aevt:`, `astat:`, `arl:`), `password.ts` (scrypt), `session.ts` (httpOnly `sl_session` cookie, `currentAccount`, `sameOrigin`), `claim.ts`, `delete.ts`, `email.ts` (Resend), `admin-report.ts`, `client.ts` (browser helpers). Types in `lib/types/account.ts`.
- `app/api/account/*` — signup, signin, signout, me, claim, runs/[id], forgot, reset, export, delete, stat. Cookie-authenticated POSTs check `sameOrigin`; sign-up, sign-in and reset are rate-limited.
- A run saved to an account has `accountId` on its `pr:<id>` record and **no expiry**; other runs keep the 90-day expiry. A login created while a run is in flight leaves `claim:<requestId>`, which `saveProdRun` honours, so the report reaches the account even if the tab closes. Integrative reports are listed on their clinical run (`integrativeIds`) and are kept, exported and deleted with it.
- Screens: the "Your result is ready" step on `/analysis`, shown when the run finishes (login offer with a small skip link; nothing is asked during the wait — owner's decision 2026-12-06), the not-saved strip on results pages (`components/account/`), `/sign-in`, `/forgot-password`, `/reset-password`, `/account` ("My reports": open, download, delete).
- Tracking: daily counters (`astat:`) and per-account events feed `/admin/accounts` (login funnel, who came back after 1/7/30 days, account timeline).
- `/api/cron/account-retention` (daily) sends the inactivity notice and deletes; it never deletes without a notice sent at least 25 days earlier.
- Needs `RESEND_API_KEY` and `EMAIL_FROM` (see `.env.example`). Without the key, logins work but password reset says it is unavailable.
- The consent wording is versioned in `app/api/consent/route.ts` and `app/step-5/page.tsx`; the privacy policy and terms were rewritten for logins and are pending the owner's legal review.

## Assistant (questions about a saved report)

Built 2026-12-06 on `feature/accounts` (steps 2 and 3 of the update). Needs a login; one conversation per saved report. It sits beside the pipeline and never changes a ranking.

Answer flow, `lib/assistant/answer.ts`:
1. **Plan** (`assistantPlanner`): which lookups the question needs, as short medical search terms only.
2. **Look up** (`sources.ts`): PubMed and ClinVar (NCBI E-utilities; every call queues in `eutilsTurn` for the rate limit; optional `NCBI_API_KEY`, not set as of 2026-12-06), LitVar2 (papers that mention a named variant), MedlinePlus Genetics / MedlinePlus (plain-language condition pages), ClinicalTrials.gov v2, FDA drug labels (openFDA: one label per active ingredient, up to six, so generic copies of one drug do not crowd out another — `drug-names.ts`), the local knowledge base. Results become items `S1…`. PubMed results are not taken in relevance order: `pubmed-rank.ts` (tests in `pubmed-rank.test.ts`) puts guidelines, GeneReviews chapters, systematic reviews and reviews first, then well-cited (NIH iCite) and recent papers, and always keeps the most relevant hit. GeneReviews chapters come through PubMed (`GeneReviews[Book]`).
3. **Write** (`assistantWriter`): short statements, each with a kind — `case` (cites record items `C…` from `record.ts`), `condition` (cites `S…`), `not-established`, `general`.
   The writer must report a source's result whole (benefit and harm both), may not describe how a treatment performs in general from a case report, and may not present the drug labels found as a complete list of treatments.
4. **Code check** (`checks.ts`, tests in `checks.test.ts`): a statement needs a real citation of the right type; every number must appear in a cited item; uncited statements may not carry numbers or outcome/treatment claims.
5. **Model check** (`assistantChecker`, a different vendor's model from the writer): reads each statement against its cited text; unsupported ones are removed, and so are one-sided ones (part of a result reported when the same text gives another part that changes the picture). If this check cannot run, no answer is shown.

The checker is much stricter since it moved from gpt-4.1 to gpt-6.2-sol (2026-12-24). On the same 70 statements from twelve made-up questions, gpt-4.1 called 69 supported; gpt-6.2-sol removed 10 to 12 of the 58 that state what sources say, mostly for a result described more favourably or more broadly than its source. Expect answers and the report's sourced section to be about a fifth shorter. The blog's guide checker uses the same model and also flags more than gpt-4.1 did, so fewer guides may pass.

Rules that must hold:
- **Nothing about a condition, variant, test or treatment is stated from model memory.** No lookup result → "not established".
- **Lookups carry medical terms only**, never the visitor's narrative.
- Removed statements are stored with the conversation (`removed`, with the reason) for measurement and are never sent to the browser.

Other pieces: `store.ts` (`acase:<accountId>:<runId>` — messages, additions, tick-offs; deleted and exported with the report), routes under `app/api/assistant/[runId]/` (state, `ask` SSE, `feedback`, `additions`, `checklist`, `update`), the page `app/assistant/page.tsx`, and `components/assistant/ask-about.tsx` ("Ask about this" on results and next steps). A report can have several conversations (owner, 2027-01-01): each message carries a `conversationId`, the list is worked out from the messages (`lib/assistant/conversations.ts`; messages saved earlier have none and form the first conversation), and an answer sees only the earlier questions of its own conversation. `GET /api/assistant` lists the conversations of every report the account holds. The page is laid out like a chat application: conversations on the left (a drawer on a phone), the open one in the middle, the question box fixed at the bottom, "Back to your report" fixed at the top left, and nothing on the right. "Ask about this" starts a new conversation named after the item. The next-steps tick list and the urgent-signs box are no longer shown there (the `checklist` route and stored ticks remain); adding a result or document opens from a button under the question box, and "what moved" shows at the top of a new conversation, because the site's pages say both can be done here. "Update my analysis" folds the visitor's additions into their saved intake and sends them back through Review → consent → the unchanged pipeline; the assistant then shows what moved (`compareRuns` in `access.ts`). Measures are on `/admin/accounts`.

## Home (after the report) and "Answer more questions"

Built 2027-01-01 (owner's decisions the same day). The flow stays linear up to the report; after it, a signed-in person's place is `/home` (`app/home/page.tsx`, data from `GET /api/home`): the report's possible diagnoses (same names, order and figures as the report's own list), their record (what the analysis was given: symptoms, findings reported absent, test results, the history; and what has been added since), their conversations, and "Answer more questions". Every diagnosis and every record item has a chat button that starts a conversation about it (`/assistant?run=…&about=…`). The header link reads "Your Home" once signed in; the report and next-steps pages end with a card that leads there (`components/home/home-card.tsx`); sign-in lands there.

- **Home needs a login.** Someone without one who opens `/home` (from any link) is asked to create it; the report in their browser is saved to the new login. The report itself can still be seen without a login.
- **One voice.** Conversations are the existing assistant (plan, look up, write, two checks). There is no chat with a single named specialist (owner's decision; CareTeam has that, SecondLook does not).
- **Answer more questions** (`lib/assistant/followup.ts`, pure, tests in `followup.test.ts`; `followup-run.ts`; routes `app/api/assistant/[runId]/questions` and `…/questions/answer`; screen `app/home/questions/page.tsx`, which reuses the interview's question and between-rounds components). The report's five AI specialists (`pipelineMetadata.specialistPool.selected`) each take one turn as **interview** specialists under the v2 rules, given the history, the report's ranked list and data gaps, what was added since, and the questions already asked; up to five questions are kept per set (`pickQuestionsV2`: one question per fact). A set with a question still waiting is finished before a new one is written, and an empty set is not asked for again until something is added. Limits: 8 sets per account per hour, 30 per report.
- **Answers go to the record, not the ranking.** They are stored on the report's `acase:` record (`followups`), shown on Home under "Added since this report", citable by the assistant (`buildRecordItems`), and included in the account export. The analysis and the report are untouched.
- **The analysis is run again only when the person asks** ("Update my analysis", on Home, after a set of questions, and in the assistant's add dialog). The update route writes the additions and the answers (as first-person lines, like the interview's) into the history and sends the person through "What we understood" and consent, as before.
- **Five updates per account** (`UPDATE_LIMIT`). Pressing the button uses none: the route notes `pendingUpdate` on the account, and `addRunToAccount` counts the update when the new report is saved to the account within two days (`countsAsUpdate`). An update that is abandoned or fails costs nothing. The limit is on this path only; starting a new case from scratch is not limited.
- **Saving answers**: the browser sends them one request at a time, each carrying every answer of the set, because the `acase:` record is rewritten whole and two saves at once lost answers in testing.
- **Not measured**: whether the further questions improve a later analysis. A set took about 15 seconds locally; cost per set was not measured (five interview-specialist calls and one selector call).

### Related-conditions display

`lib/results/related-groups.ts` (display only, owner's decision 2026-12-06): the results page shows a "closely related" panel and a tag on each card for conditions the pipeline's `differentialClusters` name together, plus any broader label made of the same words. It never changes `differentialDiagnoses`, its order or its scores. Changes to how duplicates and umbrella entries are *ranked* have not been made; they need a benchmark comparison first.

### Error monitoring (Sentry)

`@sentry/nextjs`, set up by hand in `sentry.client.config.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts` and `instrumentation.ts` (the setup wizard fails on this project's React 19 + Next 14 pairing). It is off unless `NEXT_PUBLIC_SENTRY_DSN` is set; that variable is built into the browser code, so a change needs a redeploy.

On Vercel a server function can be suspended as soon as its response is sent, and the SDK only holds it open in the edge runtime, so `sentry.server.config.ts` does it for the Node runtime: when a report is about to be sent, `waitUntil` keeps the function alive until it has gone (two seconds at most). Keep that hook.

What reaches Sentry: uncaught errors in pages and routes, a failed analysis (`app/api/analyze-patient-v2/route.ts` reports it, because the route catches the error itself), failures the waiting screen shows, and the daily model check's alerts. `/api/admin/sentry-test` (admin only) throws on purpose to check the server side.

Rules that must hold, all in `lib/monitoring/sentry-scrub.ts` (tests in `sentry-scrub.test.ts`): no request bodies, cookies, headers other than the browser type, or query strings; no log lines in the trail; no performance traces (they would carry lookup addresses with their search terms); no session replay (the screens show health information); `sendDefaultPii` stays false. A report is tagged with the run id. Sentry is listed in the privacy policy; keep the two in step.

### Daily model check

`/api/cron/model-check` (daily, `vercel.json`) sends a tiny request to every model in `lib/models.ts`. It emails the owner at `ALERT_EMAIL` (through Resend) when a model is failing (every day until fixed), when an announced shutdown in `MODEL_SHUTDOWNS` (`lib/models.ts`) is within 30 days (weekly, then daily in the last week), and when a provider lists a model it did not list on the previous check (`modelcheck:known` in Upstash). Failures also go to the server log and Sentry. Rules in `lib/monitoring/model-watch.ts` (tests in `model-watch.test.ts`).

It does not judge whether a newer model suits a stage better: that takes a benchmark run. When a provider announces a shutdown date, add it to `MODEL_SHUTDOWNS`. The email was added 2026-12-24 after o3's shutdown was caught by this check for 13 days and reached nobody.

### Pages about the product, and content written to be quoted

Added 2026-12-11 after the visit records showed AI assistants (ChatGPT mainly) sending the visitors who complete an analysis, and sending them to the homepage and FAQ, not to blog posts.

- **Product pages**: `/how-it-works`, `/methodology`, `/compare` (ChatGPT and Claude; owner's decisions: no model versions, no accuracy claim against them until the head-to-head test is rerun) and `/about` (company first, a short creator note last). All four use `components/marketing/page-shell.tsx`: each section is a question with a one-to-three-sentence answer first, and the same text feeds the page's FAQPage structured data. `/llms.txt` (`app/llms.txt/route.ts`) is a plain-text summary for AI assistants.
- **One set of facts.** The homepage, FAQ, these four pages and `/llms.txt` must agree with each other, with the pipeline as described in this file, and with the privacy policy. The benchmark figures on `/methodology` come from `scripts/best-ever-top1-report.json` and `scripts/q2-within-one-test-report.json`; do not change one without rerunning them.
- **Blog generator** (`lib/blog-gen/generate.ts`): disease posts open with a "**Short answer:**" paragraph, use question headings that name the disease, keep each section readable alone, and put symptoms, look-alike conditions and tests in tables. The grounding rule is unchanged: disease facts come only from the knowledge-base fact sheet.
- **Navigation guides** (`lib/blog-gen/guide.ts`, topics in `guide-topics.ts`): articles about the search for a diagnosis itself. They have no fact sheet, so they may state no medical fact that would need a source. Enforced by the writer prompt, a code check (`guide-check.ts`: no percentages, doses, numbers above ten, or appeals to unnamed research) and a second model from a different vendor. A guide that fails after one rewrite is not published. One guide follows every two disease posts (`pickNextGuide`).

### Traffic measurement (admin)

- **Where a visitor came from**: `lib/admin/visit-source.ts` (runs and sessions tables, and the "Visits by source" table on `/admin/sessions`).
- **What AI assistants and crawlers fetch**: `middleware.ts` runs on every page request; when the User-Agent names a known AI reader (`lib/admin/ai-agents.ts`: an assistant fetching for a live question, an AI search index, a training crawler, or a search engine) it adds one to a daily counter (`aifetch:<day>`, `lib/admin/ai-fetch-store.ts`, kept 100 days). Only the reader's name and the page are stored. The name is self-declared and not verified. Shown on `/admin/sessions`. The same middleware still gates `/admin/*`; keep the `/admin/login` exception.
- **IndexNow**: `/api/cron/indexnow` (daily) tells Bing which pages are new or changed (`lib/indexnow.ts`; sent markers in `indexnow:sent`). The key file in `public/` is public by design.

### History notices on the Review step

Added 2026-12-25 (owner's request) after a real run whose history was one sentence plus a lab report that marked its results by highlighting: it was read into three general findings, no ranked condition met a single criterion, and nothing had told the visitor why. Two notices on `/step-4`, both advice only:

- **Few findings**: code alone. Shown when the history was read into three symptoms or fewer (`FEW_FINDINGS`; three is a judgement, not a measurement).
- **A test report whose results cannot be told from the text**: one small model call, `/api/intake-check` (`MODELS.intakeCheck`), run beside the symptom reading on the visitor's own text. It answers only whether the text holds such a report; the visitor is then asked to type the results in the clarifications box. Histories under 400 characters are not sent. A failed call means no notice.

Rules and tests are in `lib/intake/history-check.ts`. **The symptom reading (`/api/parse-symptoms`) and the pipeline are deliberately untouched**, so the benchmark cannot change; do not fold this question into the parse prompt without a benchmark run. The notices never block submitting and never enter a prompt. Which notices were shown is kept with the visit record (`form.historyNotices`) so their effect can be measured. Checked on four made-up histories and once on screen; not measured on real visitors.

### Low-confidence flag

After finalization the orchestrator sets `lowConfidenceWarning` when all top-5 scores are < 40, consensus is weak/divergent, or reliability is low. It only drives a banner on the results page; nothing is injected into prompts.

### Report scope

Two rules, both set by the owner on 2026-12-06 after a report stated, from model memory, a claim about a gene variant's severity that the published literature contradicts:

1. **What the literature says is looked up, never recalled.** `lib/assistant/report-evidence.ts` runs the assistant's plan → look up → write → code check → second-model check for the report itself and attaches `sourcedFindings` ("What published sources say": checked statements with their sources, shown on the results page and the printed report by `components/sourced-findings-card.tsx`). It starts once the ranking is final, runs beside stage 10, never feeds the ranking, and on failure the report simply has no such section. Its three model calls are not metered by the budget tracker (roughly $0.10–0.20 a run, my estimate).
2. **The specialists', merger's and report writer's own text carries no literature claims at all, not even hedged.** The narrative merger and report generator prompts drop: what studies, case series or databases show about a variant, drug or outcome; calling a variant or subtype mild, severe or classical; claims about protein or enzyme function; predictions of the patient's course; and placing the patient on a severity scale or calling the picture reassuring. The report generator is given the sourced statements so it does not contradict them, and points direct questions about outlook to that section.

The section's opening line names the condition it is about (`sourcedFindings.condition`) and says it is the first-ranked possibility, not a diagnosis. The section is shown in full however low the first-ranked score is (owner's decision 2026-12-07: an accurate description of a possible condition is wanted, grim or not).

Known limits: the lookup reads abstracts (whole, up to 6,000 characters) and can miss the key paper; the second check is a model; a weak review article is repeated as faithfully as a strong one; drug labels are found by exact phrase, so a label that uses a broader name for the condition is missed; the ranked diagnosis *label* can itself lean mild or severe and varies run to run. Checked on one real case with a named variant (three reruns) and, on 2026-12-07, on ten synthetic cases without one (no false statement found in 70; one one-sided treatment picture, which led to the drug-label and balance rules above). No clinician has reviewed the output. Do not relax rule 2, and do not let rule 1's output be rewritten by another model.

### Specialist Agents

`lib/agents/specialist-v17.ts`, one class parameterised by specialty. 15 specialty references exist in `lib/agents/specialty-reference/` (neurologist, rheumatologist, cardiologist, immunologist, endocrinologist, gastroenterologist, geneticist, hematologist, psychiatrist, oncologist, pulmonologist, nephrologist, ophthalmologist, dermatologist, general-internist). Each run uses exactly five: geneticist and general-internist always, plus the three highest-ranked by triage. The general-internist receives no KB profiles (un-anchored counterweight).

### Specialist lookups and specialty knowledge bases (v31.0.0, on `main` since 2026-12-24)

Built 2026-12-14 from `docs/specialist-knowledge-plan.md`. Merged on the owner's decision on 2026-12-24 after one 50-case run: not worse than the four earlier runs of the same cases, and under the judged grading (see Testing Framework) the right condition or its group was ranked first in 25 cases against 16 to 22 before. The run could not separate the lookups and knowledge bases from the move to gpt-6.3-astra. Numbers and limits are in the plan under "Evaluation run, 24 December 2026". A run costs about $4 (the pipeline's own estimate), up from about $2.30, and takes a median of about 340 seconds. The merge rule used for this work only was "not materially worse" (plan, section 6; `scripts/compare-std50.mjs` applies it).

Still open after the merge: the licence review of the sources has not been done, so the site explains the knowledge bases without naming, listing or quoting any source (see "What the site says about the knowledge bases" below). CareTeam, which shares this code, took v31.0.0 and v31.1.0 on 2026-12-25, including the outside literature search (owner's decision the same day), with one extra guard rule: a search containing any part of the patient's name is refused. It reads the same knowledge bases from the shared vector index, so a rebuild here changes what its specialists read too.

- **Tool loop.** `BaseAgent.callWithToolLoop` (OpenAI `/v1/responses`, `store: false`): the specialist may call lookups over several turns and must end with the same structured answer as before. Limits and their reasons are in `SPECIALIST_LOOKUP_LIMITS` (12 lookups, 3 rounds, told to answer after 100 seconds, abandoned after 240). If the loop fails, the single-call path answers and the run records `toolLoopFallback`.
- **Tools** (`lib/agents/specialist-tools.ts`): `kb_lookup_disease` and `kb_search_diseases` (the disease profiles), `specialty_kb_search` (the specialty's knowledge base), `literature_lookup` (PubMed, MedlinePlus, ClinVar, LitVar2 through `lib/assistant/sources.ts`).
- **The general internist is unchanged**: no lookups, no knowledge base, no disease profiles (owner's decision).
- **Outside searches are checked in code before they are sent** (`lib/agents/lookup-guard.ts`): at most 12 words, no sentences, no personal pronouns, no ages or dates, no run of four words copied from what the visitor wrote. A refused search is logged with the run (`rejected`) and never sent.
- **Specialty knowledge bases** (`lib/knowledge/specialty/`, build in `scripts/specialty-kb/`, record in `docs/specialist-knowledge/`): items of four kinds (criteria, differential pathway, questionnaire or score, test reference), each a set of statements taken from one fetched source, each statement carrying the passage that supports it. Disease information is not duplicated: it is the existing profiles, reached with the two disease tools.
  - A statement is published only if (1) code finds its passage word for word in the fetched text and its numbers in that passage, (2) Claude, reading the source, calls it supported, and (3) a model from another vendor, reading a second fetch of the source without seeing (2), also calls it supported. A disagreement is not resolved in either reviewer's favour: a statement or title either reviewer rejects is rewritten once from the source, using the objection, and both read it again (the `repair` step); one still rejected is left out and logged. A published item that lacks statements its source gave says so to the specialist ("Left out in review"), so it is not read as the full set. Guideline-tier sources are also checked for a newer version by both passes; a replaced source's items are held.
  - Published items live in the private vector index (`skb-<specialty>` namespaces, the item as metadata). **Source text and quotes are never committed**: working files are under `data/specialty-kb/`, which git ignores. The build writes only to `skb-` namespaces and never clears one: the default namespace is the live disease index.
  - Before a specialist's call, the items that best match the case's medical terms go in its prompt under their source labels (`knowledgeForCase`).
- **Questionnaires and scores.** A specialist may map the patient's input onto a questionnaire or score from its knowledge base (`instrumentAssessments`). The result is recorded as partial, kept only if it points at a knowledge-base item, shown on the admin run page, and never shown to visitors.
- **What a run records** (`pipelineMetadata.specialistPool.perSpecialistResults`): every diagnosis each specialist proposed, each lookup with its result count, turns, exact tokens, knowledge-base items given and applied, questionnaire assessments. The admin run page shows them (`components/admin/specialist-lookups.tsx`).
- **Switches for comparison runs:** `SPECIALIST_LOOKUPS=off` (single-call specialists), `SPECIALTY_KB=off` (no knowledge base), `SPECIALIST_LITERATURE=off` (no outside searches).

Rules that must hold:
- The report-scope rules are unchanged. Looked-up knowledge may inform the ranking, but the specialists', merger's and report writer's own text still carries no literature claims; the specialist prompt says so, and the merger and report prompts still drop them.
- Nothing in a knowledge base is written from model memory, and the build refuses to publish an item that is not confirmed twice (`isPublishable`).
- No clinician has reviewed any item. The site must not claim otherwise.
- **What the site says about the knowledge bases** (owner's decision 2026-12-25: reference and explain them, and how they make the specialists more like real specialists). The explanation is on `/how-it-works` (section `specialist-knowledge`), `/methodology` (section `specialist-libraries`, with the counts from `docs/specialist-knowledge/build-record.md`), the homepage comparison cards, `/compare`, `/faq` and `/llms.txt`. Three limits on that copy: it does not name, list or quote any source, because the licence review of the sources has not been done; it always says no clinician has reviewed the libraries; it claims no accuracy gain from them, because the one evaluation run could not separate them from the model change. If the libraries are rebuilt, update the counts on `/methodology`, `/how-it-works`, `/faq` and `/llms.txt` together.

## Knowledge Base

Disease profiles in `lib/knowledge/diseases/*.json` follow the `DiseaseProfile` schema:
- Diagnostic criteria (formal where they exist, with major/minor classification)
- Symptom tiers: pathognomonic (>90%), common (>50%), occasional (10-50%), rare (<10%)
- Each symptom has frequency percentages and body system classification
- Prevalence, demographics, differential diagnoses, red flags

The retrieval engine (`lib/knowledge/retrieval.ts`) uses multi-factor matching:
symptom overlap (weighted by tier) + body system overlap + demographic fit + prevalence prior.

Use `getDiseaseCount()` from `lib/knowledge/index.ts` for dynamic counts in prompts — never hardcode the number.

### Catalogue names, numbers, genes and subtypes (v31.1.0, on `main` since 2026-12-25)

Most profiles were built from Orphanet and could be found only under their Orphanet name. A specialist who looked one up by its OMIM name or by its gene got nothing back, and a correct gene-named answer was then scored without its profile. The pipeline also rewrites answers to a shortened catalogue form ("Chromosome 1p36 Deletion"), which an exact name comparison did not match to the profile.

`scripts/kb-catalogue-links.mjs` links each profile to its entry in the Mondo catalogue and copies **identification data only**: catalogue names (appended to `aliases`), OMIM numbers (`omimIds`, and `omimId` where it was missing), the catalogue id (`mondoId`), causative genes (`genes`, from Mondo and Orphanet's gene file) and, for a group, the conditions the catalogue places under it (`subtypes`: name, OMIM number, gene, and `profileId` when the subtype has its own profile). It never touches symptoms, criteria or findings: an earlier re-enrichment of symptoms made rankings worse and was reverted (June 2026).

- A profile is linked by its name first. Its Orphanet or OMIM number is trusted only when the names agree, because several hundred profiles carried a wrong number (one Orphanet number sat on 232 profiles). One catalogue entry gets one profile.
- Result: 7,403 of 9,275 profiles linked; 16,753 names added; an OMIM number added to 1,694 profiles; genes on 3,318; subtype lists on 1,454 group profiles. 602 Orphanet numbers and 326 OMIM numbers that were demonstrably wrong were corrected; 178 OMIM numbers that disagree with the catalogue were left alone. Every link and correction is listed in `data/kb-catalogue-links-report.json` (not in git).
- A subtype list is every condition below the group when that is at most 150, else the direct children, else nothing: a longer list is a chapter of the catalogue, not a set of subtypes.

`lib/knowledge/catalogue.ts` holds the lookups (tests in `catalogue.test.ts`). `findDiseaseByName`, the one function every stage uses to find a profile, now tries in order: exact name or alias; the name without its brackets and filler words, when one profile fits; the old substring match. A gene-named answer ("TUBB2B-related tubulinopathy") finds the profile that gene has to itself, but only when the label shares meaningful words with that profile, and it replaces a name match only when the name matched a group that lists the gene's profile as a subtype. `kb_lookup_disease` also accepts an OMIM number or a gene symbol, and for a subtype without a profile it says so and returns the group's profile.

Checked offline on 817 answer names from two saved benchmark runs: a profile was found for 641, up from 471, and no name lost its profile. This changes which answers are scored against criteria, so rankings change. Runs with it are labelled 31.1.0 (30.5.0 with lookups and knowledge bases off).

Measured once, on 25 December 2026 (the 50 std-50 cases, one run, against the one v31.0.0 run), and merged on the owner's decision. Under the judged grading the right condition or its group was in the top ten in 35 cases against 31 (4 cases gained, none lost, p = 0.13) and first in 26 against 25; the condition itself was first in 15 against 13 and in the top ten in 24 against 21. None of these differences is statistically distinguishable from run-to-run variation, so the finding is "not worse, possibly better". `scripts/compare-std50.mjs` reported no material harm. Specialists' `kb_lookup_disease` calls that found nothing fell from 198 of 1,350 to 99 of 1,432. Cost and time were unchanged (median about $4.20 and 330 seconds).

Known side effect: in three cases an exact answer was folded into its group's name with the exact condition in brackets, which earns group credit only. The matching rules were tuned on answer names from the same 50 cases the run used; a check on 519 names from 150 other cases found a profile for 407 against 325 with none lost, but no held-out benchmark run has been made.

Not done: profiles for conditions the knowledge base lacks altogether. Of the 694 distinct true conditions in the benchmark dataset, 190 have neither a profile nor a parent group within three levels.

## Testing Framework

The `/testing` page provides an automated test harness:
1. **Generate** — LLM creates a synthetic patient case with ground truth diagnosis
2. **Run Pipeline** — Full V2 pipeline analyzes the generated case
3. **Grade** — LLM grades the pipeline output against ground truth

All three steps chain automatically via "Run New Test". Difficulty levels (1-5) are multi-dimensional, not purely prevalence-driven. Grading uses a 7-tier rubric with partial credit for correct disease category/organ system even when the exact diagnosis is missed.

### Comparing benchmark runs: judged grading (the default since 2026-12-24)

`scripts/run-benchmark.mjs` records a rank for each case (`correctRank`) from two word-overlap matchers in code; no model decides it. That rank credited a wrong-gene answer in one run and withheld credit from the right-gene answer in another run of the same case, so **do not compare runs on `correctRank` alone**.

Compare runs with the judged grader, `scripts/judged-grading/` (owner's decision 2026-12-24 to keep it as the evaluation system):

- Two models from different vendors, neither used to produce a ranking (`MODELS.grader`, Claude Opus 4.7, and `MODELS.kbSecondReviewer`, gpt-6.2-sol), read each answer against the true condition. They see the truth, and are given its catalogue names, gene and parent groups from the Mondo file.
- Five verdicts per answer: the condition itself, a broader group that contains it, a different subtype of the same group, a feature of the disease only, or a different condition. Only the first two earn credit, and they are reported separately.
- A verdict belongs to a (true condition, answer name) pair and is saved in `scripts/benchmark-data/judged-verdicts.json` (not in git). Every run is scored from the same saved verdicts, so one name cannot be credited in one run and not in another.
- Where the judges disagree, the lower credit is used and the answer is listed. About 2% of answers.
- A new run file is added to `RUNS` at the top of `judge.ts`. Judging every answer of six runs of the 50 std-50 cases cost under $3.

The Mondo grader (`lib/grading/mondo-match.ts`, `scripts/grade-eval-v4.ts`) stays as the truth-blind figure comparable with published work. Its name matching misses about one answer in ten, which scores zero. No clinician has reviewed any verdict of either grader.

## Development

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm build        # Production build
pnpm lint         # ESLint
node --test --experimental-strip-types lib/pipeline/common-gate.test.ts   # gate rules
node --test --experimental-strip-types lib/assistant/checks.test.ts       # assistant provenance check
node --test --experimental-strip-types lib/assistant/pubmed-rank.test.ts  # which PubMed results are read first
node --test --experimental-strip-types lib/results/related-groups.test.ts # related-conditions grouping on the results page
node --test --experimental-strip-types lib/assistant/drug-names.test.ts   # one drug label per active ingredient
node --test --experimental-strip-types lib/monitoring/sentry-scrub.test.ts # what an error report may carry
node --test --experimental-strip-types lib/monitoring/model-watch.test.ts # when the daily model check emails the owner
node --test --experimental-strip-types lib/admin/visit-source.test.ts     # where a visitor came from (runs table)
node --test --experimental-strip-types lib/admin/ai-agents.test.ts        # which AI readers are counted, and the roll-up
node --test --experimental-strip-types lib/indexnow.test.ts               # a page is reported to Bing once per change
node --test --experimental-strip-types lib/blog-gen/guide-check.test.ts   # navigation guides carry no unsourced medical facts
node --test --experimental-strip-types lib/knowledge/specialty/checks.test.ts # a knowledge-base statement must be anchored in its source
node --test --experimental-strip-types lib/knowledge/catalogue.test.ts    # finding a disease profile by OMIM number, gene or subtype name
node scripts/kb-catalogue-links.mjs --dry-run                             # catalogue names, numbers, genes and subtypes on the profiles: counts only
node --test --experimental-strip-types lib/agents/lookup-guard.test.ts    # what a specialist's outside search may carry
node --test --experimental-strip-types lib/intake/history-check.test.ts   # when the Review step asks for more history
node scripts/specialty-kb/run.cjs status --specialty all                  # knowledge-base build: counts and cost so far
node scripts/judged-grading/run.cjs judge                                 # judge every benchmark answer not judged yet (paid; needs the dev server)
node scripts/judged-grading/run.cjs score --pair today,dec                # tables for every run, and two runs case by case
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
- **Admin APIs**: every handler under `app/api/admin/` starts with `requireAdmin(request)`, with three deliberate exceptions: `login` and `verify-password` (they are the sign-in itself), and `GET test-cases` (reads are open because test cases are synthetic or published vignettes, never visitor data; its `POST` is checked). New admin routes get the check.
- **Disease profiles**: One JSON file per disease in `lib/knowledge/diseases/`. Must pass Zod validation in `lib/knowledge/validation.ts`.
- **Content**: Markdown in `content/{type}/` with YAML frontmatter. Status must be `published` to appear on site.
- **Components**: shadcn/ui components in `components/ui/`. Custom components at `components/` root.
- **API routes**: Use Zod for input validation. Return `requestId` in all responses.
- **Run request details**: each saved run carries `client` (`RequestInfo` in `lib/admin/prod-runs.ts`): Vercel's location estimate from the IP (country, region, city, postal code, coordinates, time zone, network), browser language and device, plus `client.source` (since 2026-12-10): where the visitor first came from — referring page, campaign tags and first page opened — noted by the browser on the first visit (`lib/session-tracker.ts`), sent with the analysis request as `visitSource`, tidied and labelled by `lib/admin/visit-source.ts`. An empty `source` means a direct visit; a missing one means not recorded. Owner's decision 2026-12-06 to keep everything available; the privacy policy lists it. Shown on `/admin/runs` (Source column) and the run page.
- **UMLS mapping**: Use `searchUMLSWithFallbacks()` from `lib/umls-search.ts` — never write inline UMLS search logic.

## Important Notes

- The V1 analysis endpoint (`/api/analyze-patient`) is a single GPT-4o call — kept as fallback; nothing calls it
- The V2 pipeline streams progress via SSE (Server-Sent Events)
- Per-analysis budget cap is $25, hard-coded in `app/api/analyze-patient-v2/route.ts` (`new DiagnosticPipeline(2500)`); `ANALYSIS_BUDGET_CENTS` in `lib/env.ts` is not read by that route. A typical run costs about $4 since v31 (median $4.17 over the 50 benchmark cases, by the pipeline's own estimate); it was about $2.30 before the specialist lookups
- Intake data lives in `localStorage`/`sessionStorage` until submission. Each completed run (case + report) is saved server-side for 90 days in Upstash (`pr:<id>`), as the privacy policy states; refinements are saved onto the same record. The finished report sits in the tab's `sessionStorage`; `lib/results/last-run.ts` keeps a pointer to the run (`sl_last_run`, the run id only) in `localStorage` so the results pages can fetch it again after the tab closes — keep that working when touching the results pages
- Disease profile `confidenceInData` field tracks whether data has been human-reviewed
- General-internist is always included in specialist panel and receives no KB profiles (un-anchored counterweight)
- Geneticist is always included in specialist panel (rare diseases are disproportionately genetic in origin)
- Evidence evaluator uses two-track scoring: KB diseases against structured criteria, non-KB via clinical reasoning quality
