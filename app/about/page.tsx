import type { Metadata } from "next"
import { Bullets, MarketingPage, TextLink, pageJsonLd, type PageSection } from "@/components/marketing/page-shell"

// Company facts match the privacy policy ("Who we are"). The creator's
// details come from his own public site, hogghealth.com.
const TITLE = "About SecondLook"
const DESCRIPTION =
  "What SecondLook is, why it exists, the principles it is built on, who runs it, and how to get in touch."
const UPDATED = "2026-12-11"

const SECTIONS: PageSection[] = [
  {
    id: "what",
    question: "What is SecondLook?",
    answer:
      "SecondLook is a free online tool that helps people with unexplained symptoms explore rare and complex conditions that may fit their history. It returns a ranked list of possibilities, the test that would confirm or rule out each one, and a report to take to a doctor. It does not diagnose.",
    body: (
      <p>
        <TextLink href="/how-it-works">How SecondLook works</TextLink> describes the analysis step by step.
      </p>
    ),
  },
  {
    id: "why",
    question: "Why does SecondLook exist?",
    answer:
      "People with rare diseases often wait years for a diagnosis and see many doctors along the way. There are thousands of rare conditions, and no single doctor can hold all of them in mind. SecondLook exists to shorten that search by giving a patient and their doctor something specific to test.",
    body: (
      <p>
        The aim is modest and practical: not to replace the doctor, but to put a few well-reasoned possibilities, and the tests that
        would settle them, on the table at the next appointment.
      </p>
    ),
  },
  {
    id: "principles",
    question: "What principles is SecondLook built on?",
    answer:
      "Five: score against published diagnostic criteria rather than a model’s confidence; look facts up rather than recall them; say so when something is not known; never present a possibility as a diagnosis; and treat a person’s health information as theirs.",
    body: (
      <Bullets
        items={[
          "Criteria before confidence. A condition ranks highly because a case meets its published diagnostic criteria, not because an AI model sounds sure.",
          "Looked up, not recalled. Statements about what the medical literature says are searched for, shown with their sources, and checked against those sources before you see them.",
          "Honest about what is not known. When the sources do not settle a question, SecondLook says that instead of filling the gap.",
          "A possibility is not a diagnosis. Every report says what would confirm or rule out each condition, because that decision belongs to you and your doctor.",
          "Your information is yours. It is not sold or shared for advertising, and you can download or delete it.",
        ]}
      />
    ),
  },
  {
    id: "evidence",
    question: "How do I know whether it works?",
    answer:
      "SecondLook publishes its test results, with sample sizes and limits, on its methodology page. In short: on published rare-disease case reports the correct diagnosis was its top suggestion in roughly 34% to 48% of cases, depending on the sample and the grading. It has not been tested in a clinical study.",
    body: (
      <p>
        See the <TextLink href="/methodology">methodology page</TextLink> for the full results and what they do not show.
      </p>
    ),
  },
  {
    id: "who",
    question: "Who runs SecondLook?",
    answer:
      "SecondLook is built and operated by HoggHealth, the business name of Woggner Strategies, LLC, a California limited liability company. It is software, not a medical practice: it does not provide medical care, and no clinician reviews individual reports.",
    body: (
      <p>
        The AI models inside SecondLook come from OpenAI and Anthropic and are used through their developer services. The{" "}
        <TextLink href="/legal/privacy">privacy policy</TextLink> lists every outside service that handles data and what each one
        receives.
      </p>
    ),
  },
  {
    id: "cost",
    question: "Is SecondLook free?",
    answer:
      "Yes. SecondLook is free during its early-access period, including the account and the assistant that answers questions about your report.",
  },
  {
    id: "contact",
    question: "How do I get in touch?",
    answer:
      "Use the Feedback button on any page to send a comment or report a problem. For questions about your data, write to privacy@SecondLookDx.com.",
    body: (
      <p>
        SecondLook cannot give medical advice by email. In an emergency, call your local emergency number.
      </p>
    ),
  },
]

export const metadata: Metadata = {
  title: `${TITLE} | SecondLook`,
  description: DESCRIPTION,
  alternates: { canonical: "/about" },
  robots: { index: true, follow: true },
}

export default function AboutPage() {
  return (
    <MarketingPage
      crumb="About"
      kicker="About"
      title={TITLE}
      lede="SecondLook helps people who are still looking for an answer to their symptoms, and their doctors, decide what to test next."
      updated="December 2026"
      sections={SECTIONS}
      jsonLd={pageJsonLd({ path: "/about", title: TITLE, description: DESCRIPTION, sections: SECTIONS, updated: UPDATED })}
    >
      <section id="creator" aria-label="About the creator" className="scroll-mt-6 border border-[#d4c5b0] bg-[#faf6f0] p-5 sm:p-6">
        <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#8b2500] mb-2">About the creator</div>
        <p className="font-serif-body text-sm sm:text-[15px] text-[#5a5a5a] leading-[1.75]">
          <span className="font-medium text-[#1a1a1a]">Chris Hogg</span> created SecondLook. He has founded and run digital health
          and virtual care companies since 2011: he was co-founder and chief executive of Marley Medical, a virtual
          cardiometabolic clinic; chief operating officer, chief commercial officer and head of product at Propeller Health through its
          acquisition by ResMed; and the founder of 100Plus, later sold to Practice Fusion, where he led data science. Through
          HoggHealth he now works on programs that help people with complex and rare diseases reach specialist care. He holds a
          biology degree from Brown University and an MBA from the University of Chicago Booth School of Business. He is not a
          physician.
        </p>
        <p className="mt-3 font-serif-body text-sm text-[#5a5a5a]">
          <TextLink href="https://www.hogghealth.com">hogghealth.com</TextLink>
          {" · "}
          <TextLink href="https://www.linkedin.com/in/cwhogg/">LinkedIn</TextLink>
        </p>
      </section>
    </MarketingPage>
  )
}
