# Plan: specialist knowledge bases and lookup for the specialist agents

Written 13 December 2026 for a new session to pick up. Nothing in this plan has been built. Read `CLAUDE.md` first; this file assumes it.

This is a **proof of concept**. All the owner's decisions are made (section 4): build knowledge bases for every specialty, let specialists look things up, confirm every source twice, and check with one 50-case run before and one after that the change has not made the pipeline materially worse.

## 1. What the owner asked for

> "Improve our specialist agents. Build a knowledge base for each specialist that is specific to their specialty: guidelines, disease information, PROs, differential diagnosis pathways, etc. Also add the ability of agents to look up information or search, if that is possible."

> "I want the specialists' KBs to be very well sourced and I want sources confirmed before publishing."

Lookup is possible. The specialist model (o3) supports function calls, and the project already has working lookup code for the assistant and the report (`lib/assistant/sources.ts`). What does not exist yet is a loop that lets a specialist call a tool, read the result and carry on.

## 2. How specialists work today (checked in the code on 13 December 2026)

| Item | Today | Where |
|---|---|---|
| Panel | 5 per run: geneticist and general internist always, plus the 3 best-matching of the other specialties, from 15 | `selectV17Specialists` in `lib/agents/specialist-v17.ts` |
| Model | o3, reasoning effort high, up to 60,000 output tokens | `lib/models.ts`, `specialist-v17.ts` |
| Call shape | One call. `callWithTools` forces a single function call to get structured output. There is no multi-step tool loop | `lib/agents/base-agent.ts` |
| Specialty knowledge | One reference sheet per specialty in the system prompt: 7 to 10 diagnostic frameworks, "see X, think Y" patterns, red flags, mimics. 8,000 to 13,500 characters each. Labelled in the code as AI-authored and intended for clinical review. No sources attached | `lib/agents/specialty-reference/*.ts` |
| Disease knowledge | The top 10 disease profiles for that specialty, re-ranked from triage's candidates | `specialty-reference/kb-rerank.ts`, `specialist-v17.ts` (the `slice(0, 10)`) |
| General internist | Gets its reference sheet and no disease profiles, on purpose, as an un-anchored counterweight | `specialist-v17.ts` |
| Disease knowledge base | 9,275 profiles, all with criteria and references. 4,576 enriched from Orphanet, 4,699 marked AI-generated. No record of clinician review | `lib/knowledge/diseases/*.json` |
| Retrieval | Upstash Vector (top 350) plus BM25, narrowed to the top 75 candidates per case | `lib/knowledge/retrieval.ts` |
| Lookups | None for specialists. The assistant and the report look up PubMed (ranked), ClinVar, LitVar2, MedlinePlus, ClinicalTrials.gov, openFDA and the local knowledge base | `lib/assistant/sources.ts` (`runLookups`) |
| Time | Specialist call: median 42 seconds each, in parallel. Whole run: median about 265 to 270 seconds. Function limit 800 seconds | saved runs; December benchmark run |
| Cost | Median $1.64 a run, highest seen $2.33, by the pipeline's own estimate. That estimate uses the price table in `lib/pipeline/budget.ts`, which has not been checked against current provider prices | 40 saved runs |
| Where the cost goes | Share of tokens per run: specialists 40%, synthesis 17%, evaluation 15%, critique 7%, finalize 6%, and about 12% in stages after the ranking is settled | same runs |

Panel seats in 45 saved runs (mostly test cases, so a rough guide): geneticist 44, general internist 44, neurologist 35, endocrinologist 20, rheumatologist 20, ophthalmologist 13, immunologist 10, hematologist 10, cardiologist 6, psychiatrist 6, dermatologist 5, gastroenterologist 4, nephrologist 2, pulmonologist 1, oncologist 0.

## 3. Rules this work must follow

These come from `CLAUDE.md` and the saved feedback notes. A new session should re-read the notes named here.

1. **The merge rule for this work is "not materially worse"**, by the owner's decision of 13 December 2026. This is an exception to the standing rule in the memory note `feedback-loss-loop-revert-rubric` (nothing merges without a measured gain), and it applies to this work only. Keep the work on a branch named `loss-loop/specialist-knowledge` until the rule in section 6 is passed.
2. **The headline metric is any-credit Top-1 under Mondo grading** (memory: "Optimization Target"). Report results neutrally, with sample sizes.
3. **General, never disease-specific** (`feedback-no-specific-fixes-vigilance`). The content of a specialty knowledge base must come from one uniform process applied to every specialty, never from hand-tuning for the cases a benchmark missed.
4. **Send more to the model, not less** (`feedback-prefer-more-to-llms`). Every cap needs its cost and benefit written down.
5. **Lookups carry medical terms only**, never the visitor's own account, and a visitor's IP address is never sent to an outside service.
6. **Report scope.** The rules on visitor-facing text stay as they are: no literature claims in the specialists', merger's or report writer's own text, and the "What published sources say" section keeps its own checks. What changes, by the owner's decision, is that looked-up knowledge may now inform the specialists and so the ranking. Update `CLAUDE.md` if it ships.
7. **The common-explanations track is not touched.**
8. **On a version change:** follow `feedback-upversion-checklist`, update `docs/secondlook-overview.html`, `CLAUDE.md`, and the site pages that describe the specialists (`/how-it-works`, `/methodology`, `/compare`, `/llms.txt`, FAQ, homepage) so they agree.
9. **Every model call goes through `fetchWithResilience`.** Model ids live in `lib/models.ts`.
10. **CareTeam shares this code** (`project-careteam-fork`). Decide at the end whether to cherry-pick.
11. **Source text is not committed to this repository** (decision B). Source lists, with names and identifiers only, can be.

## 4. Decisions (all made by the owner on 13 December 2026)

| # | Decision, in the owner's words | What it means for the build |
|---|---|---|
| A | PROs are "knowledge for specialists. They can use the patient input with validated PROs to make better predictions on diagnoses." | The knowledge base holds validated questionnaires and clinical scores with their items and scoring rules. A specialist maps what the patient wrote onto the relevant instrument and uses the result as evidence (section 5.4). Visitors are not asked to fill in questionnaires |
| B | For the proof of concept, use the sources that give the best results | Record the licence of every source. Source text is kept out of this repository, in local files that git ignores and in the private index. Licences are reviewed before any wider use. The owner's exact wording is in the project's saved note |
| C | Looked-up knowledge may inform the ranking. "This is a big change but I want to try it. Agree we need to benchmark before and after." | Section 6 |
| D | "I just want to know if it got materially worse... we don't need to run 235 cases. I think we can run 50 before and 50 after and get a directional answer. Probably run the same cases." | Section 6: one 50-case pack, before and after, same cases |
| M | "No worse is enough to merge." A gain is "a nice to have finding" | A deliberate exception, for this work only, to the standing rule that nothing merges without a measured gain |
| H | "I want the specialists' KBs to be very well sourced and I want sources confirmed before publishing." Confirmed means "by you, but double checked." | Section 5.3. Claude confirms every source, and a second, independent check repeats the confirmation. There is no owner sign-off step |
| H3 | Publishing means going live to the specialists, and anything said about it on the site: "yes that is what I meant" | Nothing reaches a specialist in production, and nothing is claimed on the site, until the confirmation in 5.3 is complete |
| G | "Do all specialists", not four first | Knowledge bases are built for every specialty in one pass |
| E | "General internist stays as is" | The general internist keeps its reference sheet and gets no disease profiles, no tools and no specialty knowledge base. That leaves 14 knowledge bases. (Reading "as is" to include no tools and no knowledge base is Claude's; check if in doubt) |

**One thing the owner has not been asked to confirm:** the numbers that define "materially worse" in section 6. They are Claude's working definition.

## 5. Design

### 5.1 A tool loop for specialists

Add a multi-step call to `BaseAgent` (working name `callWithToolLoop`): the model may call tools, gets the results back, and must finish by calling the existing structured-output function. The current single-call path stays as the fallback, and is what the general internist keeps using.

- **Limits, with reasons written down when set:** a ceiling on tool calls per specialist and a time limit per specialist. A specialist that runs out of time answers with what it has. A specialist that fails is dropped, as today.
- **Logging:** every tool call, its query and how many results it returned goes into the run's metadata, so the admin run view shows what each specialist looked up and the benchmark can report tool use.
- **To verify first:** that o3 accepts function tools with reasoning effort "high" over several turns on the chat completions endpoint. `lib/models.ts` says o-series models do; confirm with one real call before building on it.

### 5.2 Tools, in the order they should be built

| Tool | What it does | Outside call? |
|---|---|---|
| `kb_lookup_disease` | Returns the full profile of a named disease: criteria, symptoms with frequencies, differentials, red flags | No |
| `kb_search_diseases` | Finds profiles matching a list of clinical features, reusing `findMatchingDiseases` | No |
| `specialty_kb_search` | Searches that specialty's knowledge base (section 5.3) | No |
| `literature_lookup` | Wraps the existing lookups in `lib/assistant/sources.ts`: guidelines and reviews on PubMed, GeneReviews, MedlinePlus, ClinVar, LitVar2 | Yes |

The first two matter because a specialist today is told it may propose conditions beyond the ten profiles it was shown, but has no way to check their criteria.

Candidates to evaluate, not yet verified: phenotype-matching services that take HPO terms and return ranked rare diseases (the Monarch Initiative's API, PubCaseFinder). These are from memory; check that they exist, work and permit this use before planning around them.

### 5.3 A knowledge base per specialty, well sourced and confirmed twice

**Content types**

| Type | What an item holds |
|---|---|
| Guideline or diagnostic criteria | Name, issuing body, year and version, the criteria in structured form |
| Disease information | Not new content: the specialty's slice of the existing 9,275 profiles, searchable in full, not only the ten shown |
| Differential pathway | A presenting problem, its branches, and the finding or test that separates each branch |
| PRO or clinical score | Name, what it measures, the items, the scoring rules and bands, what a score suggests diagnostically, and its validation |
| Test reference | What a test shows, and when a normal result does not rule a condition out |

**The source standard**

1. **Every item has a source with a stable identifier:** a PubMed id, DOI, NCBI Bookshelf id, Orphanet number, or the issuing body's own address. An item with no source is not written.
2. **Preferred sources, in order:** guidelines and consensus criteria from the specialty's professional bodies; GeneReviews and Orphanet; systematic reviews; other reviews. The tiers are the ones `lib/assistant/pubmed-rank.ts` already uses.
3. **Nothing from model memory.** An item is extracted from the fetched text of its source, by the rule the assistant already follows.
4. **Each item records:** the source's name, issuing body, year, version, identifier, link and licence; the evidence tier; how the item was made; and its confirmation status.

**Confirmation gates.** An item is "published", meaning compiled into the index the specialists read, only after all four. The owner's instruction is that Claude confirms the sources and that the confirmation is double-checked.

| Gate | Check | How |
|---|---|---|
| 1. The source is real | The identifier resolves, and the title, year and issuing body match what the item records | Automated, against PubMed, Crossref or NCBI Bookshelf |
| 2. The source says it | Each statement in the item is supported by the fetched source text. Numbers and thresholds must appear in it | Code check plus a second model from a different vendor, as in `lib/assistant/checks.ts` and the assistant's checker. Unsupported statements are removed; an item whose key fields fail is rejected |
| 3. The source is current | A newer version or a replacement of the guideline is looked for and flagged | Automated search; a flagged item is held until the newer source is used or the flag is explained |
| 4. The double check | Gates 1 to 3 are repeated independently: the source is fetched again and each item re-read against it by a reviewer that has not seen the first verdict | A separate pass, by a separate agent or session. An item passes only if both passes agree. Disagreements are resolved by reading the source, and logged |

Each item carries a status: unconfirmed, confirmed once, or confirmed twice. Only items confirmed twice enter the live index, and the build script refuses to compile anything else. A confirmation log records, for every source, what was checked, when, and the result of each pass. A summary page per specialty (sources, issuing bodies, years, links, items drawn from each, anything rejected) is produced for the owner to read; it is a record, not an approval step.

**Storage.** A Zod schema beside `lib/knowledge/validation.ts`. Item files under a directory that git ignores (decision B), compiled and embedded into Upstash Vector, one namespace per specialty, with the embedding model the disease index already uses. The schema, the scripts and the source lists (names and identifiers, no copied text) can be committed.

**How content is made (one recipe for every specialty):**
1. List candidate sources for the specialty.
2. Fetch the source text.
3. Extract items from that text only.
4. Run gates 1 to 3.
5. Run gate 4, the independent double check.
6. Embed and compile the items confirmed twice, and write the summary page.

**How a specialist uses it:** before the call, retrieve the passages that best match the case's medical terms and add them to the prompt under their source labels; during the call, `specialty_kb_search` finds more. Because every item names its source, the run's metadata can show which sources each specialist drew on.

**The existing reference sheets** have no sources. They stay as a primer during the experiment. If the proof of concept is merged, regenerate them from the confirmed knowledge base.

### 5.4 Using validated PROs and scores with the patient's own input

- The specialist picks the instruments relevant to the case from its knowledge base.
- It maps what the patient wrote onto each instrument's items, marking every item as answered by the input or not answered.
- It scores what can be scored. A partial score is reported as partial, with the items it rests on, and is never presented as a validated total.
- The result is evidence for or against candidate conditions, cited to the instrument.
- Items that would change the picture and that the patient did not address go forward as candidate clarifying questions. The pipeline already asks one to five yes-or-no questions after the first ranking; this gives it better ones.
- The existing rule holds: nothing in visitor-facing text states what a score means for the patient's outlook.

### 5.5 Guards on outside lookups

- **Terms only.** A specialist writes its own queries, so a query could carry part of the visitor's account. Check every outgoing query in code: short, no sentences, no ages or dates, and no run of words copied from the visitor's text. Reject and log what fails.
- **Pacing.** Five specialists in parallel share NCBI's limit; all calls already queue through `eutilsTurn`.
- **Caching** by search term.
- **Timeouts** on every source.

## 6. Measurement: 50 cases before, the same 50 after

The owner wants one thing from the evaluation: to know whether the change made the pipeline **materially worse**. A gain is a welcome extra. The answer is meant to be directional.

### How cases are run and scored

- **Runner:** `scripts/run-benchmark.mjs` (the `benchmark` skill), against a dev server on this machine. Each case is a published case report from Phenopacket2Prompt with a known diagnosis, posted to the real analysis endpoint and taken through the whole pipeline. One case takes about 265 seconds; 50 cases take about 3.7 hours one at a time.
- **Scoring:** a name matcher finds the rank of the known diagnosis in the top ten. A model grader (Anthropic) gives its own rank; the recorded rank is the better of the two. Separately, `scripts/grade-eval-v4.ts` maps both to the Mondo ontology and gives the any-credit figure, which is the headline.
- **The pack:** "std-50", a fixed list of 50 case ids (`--std-50`). It leans toward cases the pipeline can solve, so it suits before-and-after comparison and not absolute claims.

### Before

A std-50 run of pipeline version 30.2.0 from 5 December 2026 is already on disk: `scripts/benchmark-data/results.v30.2-std50.jsonl`, with six cases rerun in `results.v30.2-std50-rerun6.jsonl`. Versions 30.3.x changed only stages after the ranking, so it is the "before" for the current ranking, at no cost: 18 of 50 correct at Top-1, 33 of 50 in the Top-10.

- **Use it as the before.** Do not pay for a fresh one up front.
- **Rerun the before only if the after looks worse.** The models behind the pipeline can drift between December and the day of the after-run (see `feedback-detect-code-vs-model-regression`). A fresh before on the same day separates "our change did this" from "the models changed". That is the one case where a second 50 is worth paying for.

### After

The same 50 cases, on the branch build with everything in place, compared case by case.

### What "materially worse" means (Claude's working definition; the owner can change the numbers)

Between the June and December runs of this pack, 13 of 50 cases changed their Top-1 result (6 gained, 7 lost) and 4 changed their Top-10 result. One run before and one after therefore cannot show a small change in either direction. It can show a large one.

Cases right in both the June and December runs are "stable hits": 12 at Top-1 and 31 at Top-10. Losing a stable hit is stronger evidence of harm than the same count across the whole pack.

**Materially worse, do not merge**, if any of these:
- more than 2 of the 31 stable Top-10 hits are lost
- more than 3 of the 12 stable Top-1 hits are lost
- Top-10 falls by more than 3 cases of 50
- Top-1 falls by more than 6 cases of 50
- a guardrail is clearly breached: runs timing out or nearing the 800-second limit, specialists failing more often, cost per run well above today's, search queries carrying the patient's words, or items citing sources that do not support them

**Otherwise: no material harm seen, merge.** Report it in those words. On one 50-case pair, a Top-10 drop smaller than about 7 points or a Top-1 drop smaller than about 12 cannot be ruled out.

**If it looks better,** say so with the same caution, using specialist recall (did any specialist propose the right diagnosis), Top-3 and average rank as well as Top-1.

Also report, from the same run: cost and time per run, tool calls made and how often they returned something, how many distinct conditions the specialists proposed between them, and a breakdown of misses (never retrieved; retrieved but not proposed; proposed but ranked low).

### Smoke tests while building

Before paying for the 50, run three to five cases at each stage to confirm the pipeline completes, tools are called, and nothing times out. These cost a few dollars and are not evidence about accuracy.

### What this design does not test

The benchmark cases are written by clinicians. Scoring a validated questionnaire from a patient's own words (section 5.4) can only show on patient-style input, which this pack does not have. Run a handful of the saved synthetic patient cases as a smoke test of that feature, and say plainly that its effect on accuracy is unmeasured.

### Cost

By the pipeline's own estimate, and assuming tool use adds 10% to 30% per run:

| Item | Rough cost |
|---|---|
| Before | $0, already run |
| After, 50 cases | $90 to $110 |
| Smoke tests | $10 to $20 |
| Building 14 knowledge bases with both confirmation passes | not yet known; a guess is $100 to $250. Measure it on the first specialty and report before doing the rest |
| A fresh before, only if the after looks worse | $80 |

## 7. Phases

**Phase 0: preparation.** No behaviour change.
- Create the branch.
- From the June and December runs on disk, list the stable hits and classify the December misses (never retrieved; retrieved but not proposed; proposed but ranked low). This costs nothing and shows where knowledge could help.
- Confirm with one real call that o3 accepts tools over several turns at high reasoning effort.

**Phase 1: tool loop and the two internal disease tools.**
- `callWithToolLoop`, `kb_lookup_disease`, `kb_search_diseases`, logging, admin view of tool calls.
- Smoke test.

**Phase 2: knowledge bases for the 14 specialties.**
- Schema, source lists, fetch, extraction, the four confirmation gates, the confirmation log and summary pages, index, retrieval into the prompt, `specialty_kb_search`, PRO scoring (section 5.4).
- Build one specialty end to end first to measure the cost and time of the recipe, report it, then run the rest with the same recipe.
- Nothing enters the live index unless confirmed twice.
- Smoke test.

**Phase 3: outside lookups for specialists.**
- `literature_lookup` with the guards in 5.5. Evaluate the phenotype-matching services.
- Smoke test.

**Phase 4: the after-run and the decision.**
- Run the same 50 cases. Apply section 6.
- No material harm: merge, then version change, documentation, site pages, CareTeam decision. Source licences (decision B) are reviewed before anything is said publicly about the sources.
- Materially worse: rerun the before to rule out model drift, then keep the branch and report what was learned.

## 8. Risks

| Risk | Why it matters | What limits it |
|---|---|---|
| One before and one after is a blunt test | 13 of 50 cases changed Top-1 between two earlier runs | Stable hits; a rule that only fires on large drops; results reported as directional |
| Time | Tool calls add turns. Runs take about 270 seconds of an 800-second limit | Time limit per specialist; smoke tests at every phase |
| Cost | More calls per specialist | Reported per run; the $25 cap stays |
| Less diversity | More shared knowledge could make the specialists agree more | Knowledge is per specialty; watch distinct hypotheses per run |
| The benchmark cannot see PRO scoring | It uses clinician-written cases | Smoke test on saved synthetic patient cases; effect on accuracy stated as unmeasured |
| The benchmark is contaminated | Published cases may be in the models' training data | Stated on `/methodology`; paired comparison still holds |
| Source licences | Guidelines and questionnaires carry different licences | Licence recorded per source; source text kept out of the repository; reviewed before anything is said publicly or scaled up |
| Privacy | A specialist could put the visitor's words into a search | The query check in 5.5 |
| Wrong or stale content | Items are extracted by models, and both confirmation passes are done by models | The four gates in 5.3; the confirmation log; no clinician has reviewed anything, and the site must keep saying so |
| Partial PRO scores over-read | A questionnaire scored from free text is not a validated score | Section 5.4: partial scores are labelled and used as evidence only |
| Building 14 knowledge bases is the largest unknown | Its cost and time have not been measured | Build one first, report, then the rest |

## 9. Where a new session starts

1. Read `CLAUDE.md`, this file, and the memory notes named in section 3.
2. No decisions are waiting on the owner. Mention once that the "materially worse" numbers in section 6 are Claude's and can be changed.
3. Create the branch `loss-loop/specialist-knowledge`.
4. Start Phase 0. State the API cost before each paid run.
