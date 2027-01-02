import type { Metadata } from "next"
import { Bullets, MarketingPage, Steps, TextLink, pageJsonLd, type PageSection } from "@/components/marketing/page-shell"

// Every statement here must match what the pipeline does (CLAUDE.md) and what
// the privacy policy says. When either changes, change this page and its date.
const TITLE = "How SecondLook works"
const DESCRIPTION =
  "What SecondLook is, who it is for, what you enter, what the analysis does with it, what the report contains, and what it cannot do."
const UPDATED = "2026-12-25"

const SECTIONS: PageSection[] = [
  {
    id: "what-it-is",
    question: "What is SecondLook?",
    answer:
      "SecondLook is a free online tool for people whose symptoms have not been explained. You describe what has been happening, and in about ten minutes it returns a ranked list of rare and complex conditions that fit your history, the test that would confirm or rule out each one, and a report to take to your doctor. It does not diagnose.",
    body: (
      <p>
        It is software, not a medical service: no doctor reads your case. Its purpose is to give you and your own doctor something
        specific to test, for the situations where the usual tests have come back normal and nobody has connected the symptoms.
      </p>
    ),
  },
  {
    id: "who-it-is-for",
    question: "Who is SecondLook for?",
    answer:
      "It is built for people who are still looking for an answer: adults who have seen several doctors without a diagnosis that fits, parents trying to make sense of a child’s symptoms, and people whose diagnosis does not explain everything they experience.",
    body: (
      <>
        <p>It is not the right tool in two situations:</p>
        <Bullets
          items={[
            "An emergency. Trouble breathing, chest pain, sudden weakness, confusion or thoughts of self-harm need emergency care, not a website.",
            "An ordinary short illness. SecondLook is designed around rare and complex conditions. It does say so when a common condition looks like the more likely explanation, but that is a check, not its main job.",
          ]}
        />
      </>
    ),
  },
  {
    id: "what-you-enter",
    question: "What do I need to enter?",
    answer:
      "A sentence or two about what has been happening, and your age and sex. Five AI specialists, chosen for your case, then ask you up to about twenty short questions, most of them answered with one tap. Documents such as lab reports, letters and medical records are optional and can be added at any point. Before anything runs, SecondLook shows you what it understood, in medical terms, so you can correct it.",
    body: (
      <Bullets
        items={[
          "You do not need medical vocabulary. Plain description works; the tool maps it to medical terms and shows you the result.",
          "What you say you do not have matters too. Findings you report as absent are kept and used.",
          "More detail gives a better result: the order things happened in, tests already done and what they showed, and family history.",
          "Each question says which AI specialist asked it and why. If you are not sure of an answer, say so: it is recorded as unknown, not as a no.",
          "If an answer suggests you may need urgent care, SecondLook says so at once instead of waiting for the report.",
        ]}
      />
    ),
  },
  {
    id: "the-analysis",
    question: "What happens during the analysis?",
    answer:
      "Your case goes through a fixed sequence: five AI specialists, chosen from 15 possible specialties, review it separately, working from reference libraries for their own fields; each candidate condition is scored against published diagnostic criteria; a separate model challenges the ranking; and the list is revised before the report is written. It takes about ten minutes.",
    body: (
      <Steps
        items={[
          {
            title: "Your history is read into findings",
            text: "Symptoms, test results and the things you said you do not have are extracted and mapped to standard medical terms.",
          },
          {
            title: "Five AI specialists are chosen from 15 possible specialties",
            text: "A geneticist and a general internist review every case. The other three are the specialties, out of the 15, that best match your symptoms. Each reviews the case on its own and proposes conditions with its reasons. The 15 specialties are neurology, rheumatology, cardiology, immunology, endocrinology, gastroenterology, genetics, hematology, psychiatry, oncology, pulmonology, nephrology, ophthalmology, dermatology and general internal medicine.",
          },
          {
            title: "Each AI specialist works from its own field’s references",
            text: "An AI specialist is given the passages from its specialty’s reference library that match your case: published diagnostic criteria, the usual ways of telling similar conditions apart, clinical scores, and what a test does and does not show. Before it answers it can also look up a disease profile, search its library again, or search the medical literature. The general internist reviews without any of this, so one opinion on the panel is independent of it.",
          },
          {
            title: "Candidates are scored against diagnostic criteria",
            text: "SecondLook holds profiles of more than 9,000 rare diseases, with published diagnostic criteria where they exist. A candidate’s score reflects how much of its criteria your case meets, not how confident a model sounds.",
          },
          {
            title: "The ranking is challenged",
            text: "A first ranking is drawn up. A separate AI model then critiques it, and the list of up to ten conditions is revised.",
          },
          {
            title: "Common conditions are checked separately",
            text: "A separate review asks whether a common condition explains your symptoms better than anything on the rare-disease list. If it does, the report says so in words.",
          },
          {
            title: "Published sources are looked up",
            text: "For the first-ranked condition, and for a gene variant if you named one, SecondLook searches medical references and writes short statements with their sources. Each statement is checked against the text it cites, and removed if the source does not support it.",
          },
        ]}
      />
    ),
  },
  {
    id: "specialist-knowledge",
    question: "What makes the AI specialists more like real specialists?",
    answer:
      "A real specialist does not work from memory alone: they know their field’s diagnostic criteria, how to tell its similar conditions apart, its scoring tools and its tests, and they look things up. Each AI specialist is set up the same way, with a reference library for its own field, built from published medical sources, and the ability to look things up while it reviews your case. They are still AI models, not doctors, and no clinician has reviewed the libraries.",
    body: (
      <>
        <Bullets
          items={[
            "There are 14 libraries, one for each specialty except general internal medicine. Together they hold more than 1,900 entries, made of nearly 16,000 statements taken from more than 800 published sources: guidelines, diagnostic-criteria papers and review articles indexed in PubMed.",
            "An entry is one of four kinds: diagnostic criteria or a guideline, a pathway for telling similar conditions apart, a validated questionnaire or clinical score, or a reference for what a test shows and when it is useful.",
            "Every statement is stored with the exact passage of the source that supports it. Before a statement is used, code confirms that the passage appears word for word in the source and that every number in the statement is in that passage. Two AI models from different companies then read it against the source independently. A statement either one rejects is rewritten once from the source and checked again; if it is still rejected, it is left out.",
            "While reviewing your case an AI specialist can also look up any of the more than 9,000 disease profiles by name, gene or catalogue number, and search PubMed and other public medical references. These searches carry short medical terms only, never your account of your symptoms.",
            "The general internist has no library and no lookups, by design. It is the panel’s independent view, formed without the material the other four work from.",
          ]}
        />
        <p>
          The libraries shape how the AI specialists reason about your case. They are not quoted in your report: the statements about
          published sources that you do see are looked up and checked separately, as described above. How the libraries were built,
          and their limits, are on the <TextLink href="/methodology#specialist-libraries">methodology page</TextLink>.
        </p>
      </>
    ),
  },
  {
    id: "the-report",
    question: "What is in the report?",
    answer:
      "Up to ten conditions in ranked order, each with a score, what in your history fits and what is still unknown. For each one you get the test that would confirm it or rule it out, the kind of specialist to see, and the signs that mean you should seek urgent care.",
    body: (
      <Bullets
        items={[
          "A few yes-or-no questions follow the first ranking. Your answers re-rank the list.",
          "A section called “What published sources say” gives sourced statements about the first-ranked condition, each linked to where it came from.",
          "When the evidence is thin, the report carries a notice saying its confidence is low.",
          "You can print the report or save it as a PDF to take to an appointment.",
        ]}
      />
    ),
  },
  {
    id: "afterwards",
    question: "What can I do after I get the report?",
    answer:
      "With a free account (an email address and a password) your case is saved on your own Home page, and you can keep working on it: ask questions about your report, answer more questions from your AI specialists, add new test results, and have the analysis updated to show what changed.",
    body: (
      <Bullets
        items={[
          "The assistant answers from your own report and from sources it looks up for your question, including PubMed, ClinVar, ClinicalTrials.gov and FDA drug labels. Each answer shows its sources, and when nothing settles a question it says so.",
          "Your Home page keeps your report, your record of symptoms and findings, and your conversations in one place. Each item has a button that starts a conversation about it.",
          "Your AI specialists can ask you more questions after the report. Each answer is added to your record. The report changes only when you ask for the analysis to be updated.",
          "Updating sends your case, with what you added, back through the same analysis, and you are shown what moved. An account can update its analysis five times.",
          "You can open your reports on any device, download everything, or delete a report or your whole account.",
          "An account is optional. You can see your result without one.",
        ]}
      />
    ),
  },
  {
    id: "limits",
    question: "What does SecondLook not do?",
    answer:
      "It does not diagnose, prescribe or replace a doctor. It cannot examine you or order tests, no clinician reviews your individual report, and it can be wrong: the true answer may be lower on the list or missing from it.",
    body: (
      <>
        <Bullets
          items={[
            "The result depends on what you enter. A short or incomplete history gives a weaker ranking.",
            "Its accuracy has been measured on published medical case reports, not on visitors’ own descriptions of their symptoms.",
            "A condition appearing on your list is a possibility to discuss with your doctor, not a finding.",
          ]}
        />
        <p>
          The test results and their limits are set out on the <TextLink href="/methodology">methodology page</TextLink>.
        </p>
      </>
    ),
  },
  {
    id: "cost-and-data",
    question: "What does it cost, and what happens to my data?",
    answer:
      "SecondLook is free during early access, including the account and the assistant. Your case is processed by AI models from OpenAI and Anthropic through their developer services. It is not sold and not shared for advertising.",
    body: (
      <>
        <Bullets
          items={[
            "Without an account, your case and report are kept for 90 days and then deleted.",
            "With an account, they are kept until you delete them.",
            "Lookups in medical references send only a short medical term, such as a condition or drug name, never your account of your symptoms.",
          ]}
        />
        <p>
          The <TextLink href="/legal/privacy">privacy policy</TextLink> has the full detail, and the{" "}
          <TextLink href="/faq">FAQ</TextLink> covers more questions.
        </p>
      </>
    ),
  },
]

export const metadata: Metadata = {
  title: `${TITLE} | SecondLook`,
  description: DESCRIPTION,
  alternates: { canonical: "/how-it-works" },
  robots: { index: true, follow: true },
}

export default function HowItWorksPage() {
  return (
    <MarketingPage
      crumb="How it works"
      kicker="How it works"
      title={TITLE}
      lede="You tell SecondLook your story. Five AI specialists, chosen from 15 possible specialties, review it against published diagnostic criteria for rare and complex conditions, and you get a ranked list with the test that would settle each possibility."
      updated="December 2026"
      sections={SECTIONS}
      jsonLd={pageJsonLd({ path: "/how-it-works", title: TITLE, description: DESCRIPTION, sections: SECTIONS, updated: UPDATED })}
    />
  )
}
