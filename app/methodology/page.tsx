import type { Metadata } from "next"
import { Bullets, FactTable, MarketingPage, TextLink, pageJsonLd, type PageSection } from "@/components/marketing/page-shell"

// The figures come from scripts/best-ever-top1-report.json and
// scripts/q2-within-one-test-report.json (both generated 3 July 2026). They
// are the same figures the homepage rounds. Do not change a number here
// without rerunning those scripts, and keep the homepage in step.
const TITLE = "How SecondLook is tested, and what the results mean"
const DESCRIPTION =
  "The benchmark SecondLook was tested on, the results with their sample sizes and versions, how answers were graded, and what the tests do not show."
const UPDATED = "2026-12-25"

const SECTIONS: PageSection[] = [
  {
    id: "summary",
    question: "How accurate is SecondLook?",
    answer:
      "On published rare-disease case reports with known diagnoses, the correct diagnosis was SecondLook’s top suggestion in 14 of 29 cases (48%) in the most recent random sample, and in 34% to 36% of a larger sample of 96 cases, depending on how strictly answers were graded. In that larger sample, 6 in 10 cases had either the diagnosis first or a first recommended test that would confirm it.",
    body: (
      <p>
        These are results on a research benchmark, measured in mid-2026. SecondLook has not been tested in a clinical study, and no
        clinician has reviewed its output. The sections below give the numbers, how they were produced and what they do not show.
      </p>
    ),
  },
  {
    id: "results",
    question: "What exactly was measured?",
    answer:
      "Two things: how often the correct diagnosis was the first item on SecondLook’s ranked list, and how often the case was at most one recommended test away from the correct diagnosis.",
    body: (
      <>
        <FactTable
          head={["Measure", "Result", "Sample"]}
          rows={[
            [
              "Correct diagnosis is the top suggestion",
              "14 of 29 (48%)",
              "Random sample of 29 cases, pipeline version 27, name-matching grader",
            ],
            [
              "Correct diagnosis is the top suggestion, larger sample",
              "35 of 96 (36%) by name matching; 33 of 96 (34%) by ontology grading",
              "Random sample of 96 cases, pipeline version 26",
            ],
            [
              "Diagnosis is first, or the first recommended test would confirm it",
              "60 of 96 (62.5%)",
              "Same 96 cases",
            ],
            [
              "Diagnosis is first, or one of the top five recommended tests would confirm it",
              "76 of 96 (79%)",
              "Same 96 cases",
            ],
          ]}
        />
        <p>
          The homepage rounds these to “over 40%”, “6 in 10” and “8 in 10”. All runs were made in June and July 2026.
        </p>
      </>
    ),
  },
  {
    id: "benchmark",
    question: "What is the benchmark?",
    answer:
      "Phenopacket2Prompt, a public set of 9,587 published rare-disease case reports, each with a verified diagnosis. It is used in peer-reviewed research on how well AI models diagnose rare disease.",
    body: (
      <p>
        Each case is a clinical description drawn from a published report and encoded in the GA4GH Phenopacket format
        <a href="#sources" className="align-super text-[10px] text-[#8b2500] hover:underline ml-0.5" aria-label="Source 1">[1]</a>.
        The benchmark and the evaluation method come from Robinson and colleagues
        <a href="#sources" className="align-super text-[10px] text-[#8b2500] hover:underline ml-0.5" aria-label="Source 2">[2]</a>.
        SecondLook was given each case description through its normal pipeline, with the diagnosis withheld, and its ranked list was
        compared with the known answer.
      </p>
    ),
  },
  {
    id: "grading",
    question: "How were the answers graded?",
    answer:
      "By two automated methods. Name matching counts a hit when the name of SecondLook’s top suggestion matches the published diagnosis; it is the more lenient of the two and can give credit for a near match. Ontology grading, the method the benchmark’s authors use, maps both to the Mondo disease ontology and counts a hit when the suggestion is the same disease or the disease family it belongs to.",
    body: (
      <Bullets
        items={[
          "Ontology grading gives credit for naming the right disease family when the exact subtype is not named. Counting only exact matches, the figure for the 96-case sample is 13 of 96 (14%). SecondLook often names the family when the evidence in a case cannot separate its subtypes.",
          "“One test away” was judged by a separate AI model. For each case it decided whether a positive result on the recommended test would establish the published diagnosis. No clinician made these judgments.",
          "No person graded the answers by hand.",
        ]}
      />
    ),
  },
  {
    id: "limits",
    question: "What do these results not show?",
    answer:
      "They do not show how SecondLook performs on a person’s own description of their symptoms, on cases where the answer is a common condition, or in a clinical setting. The samples are small, and the figures have not been re-measured on the current version.",
    body: (
      <Bullets
        items={[
          "The cases are published reports written by clinicians in clinical terms. A visitor’s own account is different, and accuracy on self-described symptoms has not been measured.",
          "Every benchmark case has a rare disease as its answer. The results say nothing about cases with a common explanation or with no diagnosis at all.",
          "The samples are small. For 14 of 29, the 95% confidence interval runs from about 31% to 66%; for 33 of 96, from about 26% to 44%.",
          "The case reports are public, so the AI models inside SecondLook may have seen some of them during their own training.",
          "The tests were run on pipeline versions 26 and 27. Since then the AI models inside SecondLook have been updated and the AI specialists have been given reference libraries and lookups (described below). The figures above have not yet been re-measured on the current version. This page will be updated when they are.",
          "SecondLook has not been evaluated in a clinical study, and no clinician has reviewed its reports.",
        ]}
      />
    ),
  },
  {
    id: "specialist-libraries",
    question: "How are the AI specialists’ reference libraries built and checked?",
    answer:
      "Each of 14 specialties has a library of statements taken from published medical sources. A statement is used only if code finds its supporting passage word for word in the source and two AI models from different companies, reading the source independently, both call it supported. No clinician has reviewed the libraries.",
    body: (
      <>
        <FactTable
          head={["What", "Count"]}
          rows={[
            ["Libraries", "14, one per specialty; the general internist has none"],
            ["Published sources read", "856, of which 392 could be read in full and the rest from their published abstract"],
            ["Sources that yielded at least one entry", "819"],
            ["Entries", "1,924: 522 diagnostic criteria or guidelines, 552 pathways for telling conditions apart, 265 questionnaires or clinical scores, 585 test references"],
            ["Statements written from the sources", "17,060"],
            ["Statements that passed every check and are in use", "15,881"],
          ]}
        />
        <Bullets
          items={[
            "Sources are found through PubMed, with guidelines, GeneReviews chapters and reviews preferred, and their text is fetched from the U.S. National Library of Medicine and, for the second reading, from Europe PMC where it holds the text. Nothing in a library is written from an AI model’s memory.",
            "Each statement goes through three checks. Code requires the supporting passage to appear word for word in the fetched text and every number in the statement to appear in that passage. One AI model reads each statement against the source. A model from a different company then reads it against a second copy of the source, without seeing the first verdict.",
            "A disagreement is not settled in either model’s favour. A statement either one rejects is rewritten once from the source and goes through all three checks again; if it is still rejected it is left out. In all, 1,179 of the 17,060 statements are not in use, and an entry that lost statements this way says so to the AI specialist, so it is not read as complete.",
            "Each source’s record is checked for retraction, and guidelines are checked for a newer version.",
            "Limits: the checks confirm that a source says something, not that the source is right. More than half of the sources could be read only as an abstract, so their full criteria tables are missing. Criteria published only as an image are missed. Coverage follows the 50 subjects chosen for each specialty, so a topic outside them has no entry. Two of the three checks are AI models.",
            "In December 2026 the version with the libraries and lookups was run once on a fixed set of 50 benchmark cases that earlier versions had also been run on. Its results were not worse than the earlier runs. The AI model the AI specialists use changed at the same time, so the run cannot show what the libraries themselves contributed, and no accuracy gain is claimed for them.",
          ]}
        />
      </>
    ),
  },
  {
    id: "other-checks",
    question: "How are the other parts of the report checked?",
    answer:
      "Statements about what published sources say are checked twice before they are shown: by code, which requires a real citation and that every number appears in the cited text, and by a second AI model from a different company, which reads each statement against its source. Statements that fail either check are removed.",
    body: (
      <Bullets
        items={[
          "An internal review in December 2026 ran ten made-up cases, which produced 70 such statements, and spot-checked statements against the sources they cite. It found no false statement and one one-sided description of a treatment; the rules were tightened afterwards so that a source’s benefits and harms are reported together.",
          "The check that looks for a more likely common condition was run on 44 benchmark cases with known rare diagnoses and did not wrongly suggest a common condition in any of them. It has been tested on only one case where the true answer was common.",
          "These are internal checks on small numbers of cases, not independent validation.",
        ]}
      />
    ),
  },
  {
    id: "use",
    question: "How should I use a SecondLook result, given all this?",
    answer:
      "As a list of possibilities and tests to raise with your doctor, not as a diagnosis. The right answer is often on the list and often is not first, which is why each condition comes with the test that would confirm it or rule it out.",
    body: (
      <p>
        <TextLink href="/how-it-works">How SecondLook works</TextLink> describes the analysis step by step, and the{" "}
        <TextLink href="/compare">comparison page</TextLink> sets out how it differs from asking a general AI assistant.
      </p>
    ),
  },
]

export const metadata: Metadata = {
  title: "Methodology and Test Results | SecondLook",
  description: DESCRIPTION,
  alternates: { canonical: "/methodology" },
  robots: { index: true, follow: true },
}

export default function MethodologyPage() {
  return (
    <MarketingPage
      crumb="Methodology"
      kicker="Methodology"
      title={TITLE}
      lede="SecondLook’s ranking was tested on published rare-disease case reports with known diagnoses. This page gives the results, how they were produced, and their limits."
      updated="December 2026"
      sections={SECTIONS}
      jsonLd={pageJsonLd({ path: "/methodology", title: TITLE, description: DESCRIPTION, sections: SECTIONS, updated: UPDATED })}
    >
      <section id="sources" aria-label="Sources" className="scroll-mt-6 pt-2">
        <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#6d4c30] mb-3">Sources</div>
        <ol className="font-serif-body text-xs sm:text-[13px] leading-relaxed text-[#5a5a5a] space-y-2 list-decimal pl-5">
          <li>
            Jacobsen JOB, Baudis M, Baynam GS, et al. (2022).{" "}
            <em>The GA4GH Phenopacket schema defines a computable representation of clinical data.</em> Nature Biotechnology
            40(6):817&ndash;820. <TextLink href="https://doi.org/10.1038/s41587-022-01357-4">doi:10.1038/s41587-022-01357-4</TextLink>.
          </li>
          <li>
            Robinson PN, et al. (2026).{" "}
            <em>Evaluation of large language models on rare-disease diagnosis using the Phenopacket2Prompt benchmark.</em> European
            Journal of Human Genetics. Benchmark data:{" "}
            <TextLink href="https://doi.org/10.5281/zenodo.15065293">doi:10.5281/zenodo.15065293</TextLink>.
          </li>
        </ol>
      </section>
    </MarketingPage>
  )
}
