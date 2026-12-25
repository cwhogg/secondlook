# Specialty knowledge bases

A sourced reference library for each specialist agent, built on 14 December 2026 as a proof of concept (plan: `docs/specialist-knowledge-plan.md`). One per specialty; the general internist has none, by the owner's decision.

**Status: live since 24 December 2026 (pipeline 31.0.0), described on the site since 25 December 2026.** Measured once on 50 benchmark cases: not worse than earlier runs of the same cases (`docs/specialist-knowledge-plan.md`, "Evaluation run, 24 December 2026"). No clinician has reviewed any item. The site describes how the libraries are built and checked; it does not name, list or quote sources, because the licence review below has not been done.

## What an item is

An item is a set of statements taken from one published source. There are four kinds: guideline or diagnostic criteria, differential pathway, questionnaire or clinical score, and test reference. Each statement carries the passage of the source that supports it, copied word for word. Disease information is not duplicated here: it is the existing disease profiles, which specialists reach with `kb_lookup_disease` and `kb_search_diseases`.

## How an item is made and confirmed

The same recipe runs for every specialty (`scripts/specialty-kb/build.ts`). Nothing in it names a disease or is tuned to a benchmark case.

| Step | What happens | Who does it |
|---|---|---|
| leads | 50 subjects to search for (20 criteria, 12 pathways, 10 questionnaires or scores, 8 tests). Leads are searches only; nothing a lead says enters the knowledge base | Claude |
| sources | PubMed finds candidates for each lead, ranked as the assistant ranks them (guidelines, GeneReviews and reviews first). The candidate that is on the subject and most authoritative is chosen, plus a full-text companion when that one can only be read as an abstract. Text is fetched from NCBI (PMC full text, or the PubMed abstract) | PubMed ranking code, then Claude choosing among titles |
| extract | Items are written from the fetched text only, each statement with its supporting passage | Claude |
| code check | The passage must be in the fetched text word for word. Every number in the statement must be in that passage, or be a label the source itself uses (a year, "panel 2") | Code (`lib/knowledge/specialty/checks.ts`) |
| pass 1 | The PubMed record is checked for retraction and for a recorded update. For guidelines, later publications are searched for a newer version. Claude reads every statement against the source: supported, distorted or not supported | Code and Claude |
| pass 2 | The record is looked up again in Europe PMC (same title, same year, not retracted). The text is fetched again, from Europe PMC where it serves it. A model from another vendor reads every statement without seeing pass 1. Guidelines are searched again for a newer version | Code and an OpenAI model |
| repair | A statement or title that either pass rejected is rewritten once by Claude from the source text, with the objections in front of it. The rewrite must pass the code check on both copies of the text; then both passes read it again | Code, Claude and an OpenAI model |
| publish | Only statements both passes called supported are kept. An item needs a real, current source and an accurate title by both passes. Published items go to the private vector index, one namespace per specialty | Code |

Three points about how strict this is:

- **A disagreement is not resolved in either reviewer's favour.** A statement either reviewer rejects is rewritten once from the source, using the objection, and goes through the code check and both reviewers again (the `repair` step, added 2026-12-24 at the owner's request). If either still rejects it, it is left out. A rejected title is rewritten and re-checked the same way.
- **An item says when it is not complete.** A published item whose source gave statements that were left out, by the code check or by a reviewer, carries a line the specialist sees: "Left out in review: 2 statements taken from this source (1 criterion, 1 threshold). This entry is not the source's full set."
- **The two reviewers are not equally strict.** In neurology, pass 1 called 1,285 of 1,292 statements supported and pass 2 called 1,153 supported. Most rejections come from pass 2, typically for a dropped qualifier ("may" written as "does", a rule detached from its condition).
- **Both reviewers are models.** The code check is the only part that is not.

## What it cannot do

- **Paywalled sources are read from their abstract only.** Many primary guidelines are not in PMC. Their criteria tables are then not available, and the item holds what the abstract says. Each summary page says how many sources were read in full.
- **Questionnaire items are often missing.** Validation papers frequently do not reproduce the instrument. The item then describes the instrument without its items, and a specialist cannot map a patient's input onto it.
- **A source can be weak and still pass.** The checks confirm that the source says a thing, not that the thing is right.
- **Figures cannot be read.** Criteria published only as an image are missed.
- **Coverage follows the 50 leads.** A condition nobody proposed a lead for has no item.

## Where things live

| What | Where | In git? |
|---|---|---|
| Schema, checks, run-time retrieval | `lib/knowledge/specialty/` | yes |
| Build scripts and prompts | `scripts/specialty-kb/` | yes |
| Source lists (names and identifiers, counts, outcomes, licence statements) | `docs/specialist-knowledge/sources/<specialty>.json` | yes |
| Summary page per specialty | `docs/specialist-knowledge/<specialty>.md` | yes |
| Fetched source text, items with their supporting passages, confirmation log, cost log | `data/specialty-kb/<specialty>/` | no (ignored) |
| Published items, as a specialist reads them | vector index namespaces `skb-<specialty>` | no (private index) |

Source text is kept out of this repository. The licence statement found with each text is recorded per source. Licences are reviewed before any wider use.

## Running the build

```bash
node scripts/specialty-kb/run.cjs status --specialty all             # counts and cost so far
node scripts/specialty-kb/run.cjs all --specialty neurologist         # every step for one specialty
node scripts/specialty-kb/run.cjs publish --specialty neurologist     # re-publish from the working files
```

Each step is resumable: work already done is skipped. Specialties run one after another within a process because they share NCBI's request limit (three a second without `NCBI_API_KEY`). The build writes only to `skb-` namespaces and never clears a namespace: the default namespace of the same index is the live disease index.

## How a specialist uses it

Before the call, the items that best match the case's medical terms are placed in the specialist's prompt under their source labels (up to 12 items or about 6,000 tokens). During the call, `specialty_kb_search` returns up to 6 more per search. Retrieval is by embedding similarity; the floor (`MIN_SIMILARITY`, 0.68) was set from measured scores on the neurology knowledge base and still lets some loosely related items through. The specialist is told that passages are reference material, not hints, and records which ones it applied.

When a passage is a questionnaire or clinical score, the specialist may map the patient's input onto it. The result is recorded as partial, kept only if it points at a knowledge-base item, and shown on the admin run page. It is never shown to visitors.

## Build record

See the summary page for each specialty in this folder, and `build-record.md` for totals, cost and time.
