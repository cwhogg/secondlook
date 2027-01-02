// /llms.txt: a short plain-text description of the site for AI assistants,
// in the llmstxt.org layout (title, one-paragraph summary, then links).
// Keep every fact in step with /how-it-works, /methodology and /about.
export const dynamic = "force-static"

const SITE = "https://www.secondlookdx.com"

const BODY = `# SecondLook

> SecondLook is a free online tool for people whose symptoms have not been explained. A person writes a sentence or two and answers questions from AI specialists, and in about ten minutes SecondLook returns a ranked list of rare and complex conditions that fit, the test that would confirm or rule out each one, and a report to take to a doctor. It does not diagnose.

Key facts:

- Who it is for: adults without a diagnosis that fits, parents of a child with unexplained symptoms, and people whose diagnosis does not explain everything. It is not for emergencies or ordinary short illnesses.
- How it works: a person writes a sentence or two, and five AI specialists ask up to about twenty short questions (documents such as lab reports are optional). The five AI specialists then review the case separately, chosen from 15 possible specialties (a geneticist and a general internist every time, plus the three that best match the symptoms); every specialty except general internal medicine works from its own reference library (14 libraries, more than 1,900 entries of diagnostic criteria, guidelines, differential pathways, clinical scores and test references taken from more than 800 published sources, each statement checked against its source by code and by two AI models from different companies; not reviewed by a clinician) and can look up disease profiles and the medical literature during its review; each candidate condition is scored against published diagnostic criteria from profiles of more than 9,000 rare diseases; a separate model challenges the ranking before the report is written.
- What the report contains: up to ten ranked conditions with what fits and what is unknown, the confirming test and the kind of specialist for each, signs that need urgent care, and sourced statements about the first-ranked condition.
- After the report: with a free account, a person can ask questions about their report (answers cite looked-up sources such as PubMed, ClinVar, ClinicalTrials.gov and FDA drug labels) answer further questions from the AI specialists, and add new results to update the analysis (up to five times per account). A Home page keeps the report, the record and the conversations together.
- Evidence: on published rare-disease case reports (the Phenopacket2Prompt benchmark), the correct diagnosis was the top suggestion in 14 of 29 cases (48%) in one random sample and in 34% to 36% of a 96-case sample, depending on grading. Measured in mid-2026. Not tested in a clinical study; no clinician reviews individual reports.
- Cost: free during early access, including the account.
- Privacy: cases are processed by AI models from OpenAI and Anthropic through their developer services; data is not sold or shared for advertising; a case is kept 90 days without an account, or until deleted with one.
- Operator: HoggHealth (Woggner Strategies, LLC, California). SecondLook is software, not a medical practice.

## About the tool

- [How SecondLook works](${SITE}/how-it-works): who it is for, what a person enters, the analysis step by step, what the report contains, and what it cannot do
- [Methodology and test results](${SITE}/methodology): benchmark results with sample sizes and versions, how answers were graded, and the limits of the tests
- [SecondLook compared with ChatGPT and Claude](${SITE}/compare): how a single-purpose diagnostic tool differs from a general AI assistant, and how to use them together
- [About SecondLook](${SITE}/about): why it exists, the principles it is built on, who runs it
- [Frequently asked questions](${SITE}/faq): accuracy, privacy, cost, accounts, and what to do with the results
- [Start a case](${SITE}/start): the interview

## Guides

- [Rare-disease and diagnosis guides](${SITE}/blog): plain-language articles on individual rare conditions, what they are mistaken for, and the tests that confirm them

## Optional

- [Privacy policy](${SITE}/legal/privacy): what is collected, which outside services receive it, and how long it is kept
- [Terms of use](${SITE}/legal/terms)
`

export function GET() {
  return new Response(BODY, { headers: { "Content-Type": "text/plain; charset=utf-8" } })
}
