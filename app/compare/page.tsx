import type { Metadata } from "next"
import { Bullets, FactTable, MarketingPage, TextLink, pageJsonLd, type PageSection } from "@/components/marketing/page-shell"

// Owner's decisions (2026-12-11): compare with OpenAI's and Anthropic's
// assistants, name no model versions, and make no accuracy claim against
// them until the head-to-head test is rerun on the current version. Statements about ChatGPT and
// Claude stay general on purpose: what they do varies by product and plan.
const TITLE = "SecondLook compared with ChatGPT and Claude"
const DESCRIPTION =
  "How SecondLook differs from asking a general AI assistant such as ChatGPT or Claude about unexplained symptoms, what each is good at, and how to use them together."
const UPDATED = "2026-12-25"

const SECTIONS: PageSection[] = [
  {
    id: "short-answer",
    question: "Should I use SecondLook or ask ChatGPT or Claude?",
    answer:
      "They do different jobs, and many people use both. ChatGPT and Claude are general assistants: good for explaining a term, summarising a letter, or talking a question through. SecondLook does one job: it takes your whole history through a fixed diagnostic process built for rare and complex conditions and gives you a written report for your doctor.",
    body: (
      <p>
        If you have already asked an assistant and are still without an answer, SecondLook is a different kind of second look, not
        a repeat of the same conversation.
      </p>
    ),
  },
  {
    id: "differences",
    question: "How is SecondLook different from a general AI assistant?",
    answer:
      "A general assistant answers from the conversation you have with it. SecondLook collects your history in a set form, has five AI specialists, chosen from 15 possible specialties, review it separately, scores each candidate condition against published diagnostic criteria, has a separate model challenge the ranking, and names the test that would confirm or rule out each condition.",
    body: (
      <FactTable
        head={["", "ChatGPT or Claude", "SecondLook"]}
        rows={[
          ["What it is", "A general assistant for any subject", "A single-purpose tool for unexplained symptoms"],
          [
            "How it takes your case",
            "Whatever you type; the result depends on how you ask",
            "A guided intake: history, timeline, optional lab reports and photos. It shows you what it read before it runs",
          ],
          [
            "Who reviews it",
            "One assistant answers",
            "Five AI specialists, chosen for your case from 15 possible specialties, review it separately; then a separate model challenges the ranking",
          ],
          [
            "What the reviewers work from",
            "The model’s general training and, in some products, a web search",
            "A reference library for each specialty, built from published criteria, guidelines and test references, with every statement checked against its source; the AI specialists can also look up disease profiles and the medical literature as they review",
          ],
          [
            "What the ranking rests on",
            "The assistant’s judgment",
            "Published diagnostic criteria, from profiles of more than 9,000 rare diseases",
          ],
          [
            "Sources",
            "May look things up or answer from memory, depending on the product and settings",
            "Statements about what the literature says are looked up, linked, and checked against the source before you see them",
          ],
          [
            "What you leave with",
            "A conversation",
            "A ranked list, the test for each condition, the specialist to see, and a report you can print",
          ],
          [
            "When something changes",
            "Depends on the product’s memory settings",
            "Your case is saved in a free account; add a new result and the analysis is rerun and shows what moved",
          ],
          ["Scope", "Any condition, common or rare", "Rare and complex conditions; it says so when a common one looks more likely"],
          ["Cost", "Free and paid plans", "Free during early access"],
        ]}
      />
    ),
  },
  {
    id: "assistants-strengths",
    question: "What are ChatGPT and Claude better at?",
    answer:
      "Anything conversational or outside SecondLook’s narrow job: explaining medical terms and test results in plain language, summarising long records, helping you prepare questions for an appointment, and discussing common conditions.",
    body: (
      <Bullets
        items={[
          "They are available for a quick question at any moment, with no intake to complete.",
          "They can help with everything around a diagnosis: letters, insurance forms, what a specialty does, how to describe a symptom.",
          "They cover everyday illness, which SecondLook is not designed for.",
        ]}
      />
    ),
  },
  {
    id: "accuracy",
    question: "Is SecondLook more accurate than ChatGPT or Claude?",
    answer:
      "SecondLook makes no accuracy claim against either assistant at present. Its own results on a rare-disease research benchmark are published, with their limits, on the methodology page. An earlier internal side-by-side test was run on an older version and has not been repeated on the current one.",
    body: (
      <p>
        See the <TextLink href="/methodology">methodology page</TextLink> for what has been measured.
      </p>
    ),
  },
  {
    id: "same-models",
    question: "Does SecondLook use ChatGPT or Claude?",
    answer:
      "SecondLook is built on AI models from OpenAI and Anthropic, the companies that make ChatGPT and Claude, used through their developer services. The difference is not the underlying models but what is built around them: the intake, the panel of AI specialists and its reference libraries, scoring against diagnostic criteria, and the checks on what is stated.",
    body: (
      <p>
        Under those companies’ developer terms, what you enter into SecondLook is not used to train their models. The{" "}
        <TextLink href="/legal/privacy">privacy policy</TextLink> has the detail.
      </p>
    ),
  },
  {
    id: "together",
    question: "Can I use them together?",
    answer:
      "Yes. A sensible order is: run SecondLook to get a ranked list and the tests that would settle it, take the report to your doctor, and use a general assistant to explain anything in it you do not understand.",
    body: (
      <Bullets
        items={[
          "With a free SecondLook account you can also ask its own assistant about your report. It answers from your report and from sources it looks up, and shows them.",
          "Whichever you use, treat the output as something to discuss with a clinician. None of these tools can examine you or order a test.",
        ]}
      />
    ),
  },
  {
    id: "neither-is-a-doctor",
    question: "Can any of them diagnose me?",
    answer:
      "No. Neither SecondLook nor a general AI assistant can diagnose you. A diagnosis needs a clinician who can examine you, order tests and interpret the results. What these tools can do is help you arrive at that appointment with better questions.",
  },
]

export const metadata: Metadata = {
  title: "SecondLook vs ChatGPT and Claude for Unexplained Symptoms | SecondLook",
  description: DESCRIPTION,
  alternates: { canonical: "/compare" },
  robots: { index: true, follow: true },
}

export default function ComparePage() {
  return (
    <MarketingPage
      crumb="Compare"
      kicker="How SecondLook compares"
      title={TITLE}
      lede="ChatGPT and Claude are general assistants. SecondLook is a diagnostic process built for one situation: symptoms nobody has explained. Here is what each does well."
      updated="December 2026"
      sections={SECTIONS}
      jsonLd={pageJsonLd({ path: "/compare", title: TITLE, description: DESCRIPTION, sections: SECTIONS, updated: UPDATED })}
    />
  )
}
