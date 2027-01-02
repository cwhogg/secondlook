import Link from "next/link"
import { Layout } from "@/components/layout"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Privacy Policy — SecondLook",
  description:
    "Privacy Policy for SecondLook, an AI-powered rare-disease analysis beta operated by Woggner Strategies, LLC dba HoggHealth.",
}

// Rewritten 2026-12-05 for optional logins (accounts). Drafted for the owner's
// legal review; set the date to the day this version goes live.
const EFFECTIVE_DATE = "January 1, 2027"

export default function PrivacyPage() {
  return (
    <Layout>
      <div className="bg-[#f5f0eb] py-8 sm:py-12">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 bg-white p-6 sm:p-10 border border-gray-200">
          <p className="text-xs uppercase tracking-wider text-[#8b2500] font-semibold mb-2">
            Legal
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-1">Privacy Policy</h1>
          <p className="text-sm text-gray-500 mb-8">Effective {EFFECTIVE_DATE}</p>

          <Section title="1. Plain-language summary">
            <p>
              SecondLook is a beta research preview operated by Woggner Strategies, LLC (dba
              HoggHealth). We collect the symptom narrative and demographic information you enter,
              your IP address and the approximate location it indicates, browser type and
              language, and the AI-generated analysis output. We store it on
              Vercel and Upstash, send portions to OpenAI and Anthropic so their language models
              can produce the analysis, and use the records to debug, improve, and evaluate the
              Service. You can use SecondLook without a login. If you create one, we also store
              your email address, a protected form of your password, and your answers and reports
              in your account until you delete them. If you use the assistant, we store that
              conversation with your report, and we search public medical references on your
              behalf using medical terms only.{" "}
              <strong>We do not sell your data and we do not run advertising.</strong> We
              are not a HIPAA-covered entity, have not undergone SOC 2 or HITRUST audit, and you
              should not use SecondLook for protected health information you would not be
              comfortable sharing through a non-regulated beta product. Read on for the details.
            </p>
          </Section>

          <Section title="2. Who we are">
            <p>
              Woggner Strategies, LLC, a California limited liability company doing business as
              HoggHealth (referred to in this policy as &ldquo;<strong>HoggHealth</strong>,&rdquo;
              &ldquo;<strong>SecondLook</strong>,&rdquo; &ldquo;<strong>we</strong>,&rdquo; or
              &ldquo;<strong>us</strong>&rdquo;), is the data controller for personal information
              collected through the SecondLook web application.
            </p>
          </Section>

          <Section title="3. What we collect">
            <p>When you use SecondLook we collect:</p>
            <ul className="list-disc pl-5 space-y-1 text-gray-700 mt-2">
              <li>
                <strong>Information you provide:</strong> what you write about your symptoms and
                medical history, your answers to the questions our AI specialists ask in the
                interview, demographics (age, biological sex), the text and lab values read from
                documents you add, your answers to clarifying questions in the refinement flow,
                and any feedback you submit.
              </li>
              <li>
                <strong>The interview itself:</strong> the questions that were asked, which AI
                specialists asked them, and what each was considering at the time. AI models
                read what you write from the moment you press &ldquo;Start my case&rdquo; or add a
                document, which is why that press is an agreement to it.
              </li>
              <li>
                <strong>Account information, only if you create a login:</strong> your email
                address; a salted, one-way hash of your password (we never store or see the
                password itself); the dates the login was created and last used, and the days on
                which you signed in; the version of the consent wording you agreed to; and the
                intake answers and reports you save to the account.
              </li>
              <li>
                <strong>Assistant activity, only if you use the assistant:</strong> the questions
                you ask and the answers given, the sources each answer cited, statements our
                automated checks removed before you saw the answer (kept so we can measure and
                improve answer quality), whether you marked an answer useful, information you add
                to your case (typed notes and the text read from files you upload; the files
                themselves are not kept), and which next steps you tick off.
              </li>
              <li>
                <strong>Technical information collected automatically:</strong> your IP address,
                browser user-agent, and timestamps of your requests. When you start an analysis we
                also record the approximate location our hosting provider estimates from your IP
                address (country, region, city, postal code, approximate coordinates and time
                zone), the network your request came from, your browser&rsquo;s language setting,
                your device type, and how you reached us (the page that linked to SecondLook, any
                campaign tag on that link, and the first page of ours you opened). This is stored
                with the analysis and kept for the same period.
              </li>
              <li>
                <strong>AI-generated output:</strong> the differential diagnosis ranking,
                evaluator scoring, recommended tests, and other analysis the Service produces in
                response to your input.
              </li>
              <li>
                <strong>Pipeline metadata:</strong> stage durations, token usage, model
                identifiers, and summary diagnostic logs used to monitor and improve the Service.
              </li>
            </ul>
            <p className="mt-2">
              A login is optional. Without one, we do not collect your name, email address, phone
              number, or address unless you contact us directly. With one, we collect your email
              address; we still do not ask for your name, phone number, or address.
            </p>
          </Section>

          <Section title="4. How we use it">
            <p>We use the information we collect to:</p>
            <ul className="list-disc pl-5 space-y-1 text-gray-700 mt-2">
              <li>
                Run the SecondLook AI diagnostic pipeline and return the analysis to you;
              </li>
              <li>
                If you have a login, keep your answers and reports available to you when you sign
                in, on any device;
              </li>
              <li>
                Answer the questions you ask the assistant, using your report, what you added, and
                public medical references we search for that question, and measure how often
                answers are sourced, removed by our checks, or marked useful;
              </li>
              <li>
                Send account emails: a password-reset link when you ask for one, and a notice
                before an unused account is deleted. We do not send marketing email;
              </li>
              <li>
                Count, in aggregate, how many visitors create a login and how often people come
                back, so we can tell whether the Service is useful;
              </li>
              <li>Debug pipeline failures and individual analysis runs;</li>
              <li>
                Evaluate the Service against benchmark cases, measure accuracy, and improve the
                prompts, knowledge base, and selection logic over time;
              </li>
              <li>Respond to your messages and feedback;</li>
              <li>Detect and prevent abuse, fraud, and security incidents; and</li>
              <li>Comply with our legal obligations.</li>
            </ul>
          </Section>

          <Section title="5. Where the data lives — our infrastructure stack">
            <p>
              We use the following third-party providers to operate the Service. Each link goes
              to that provider&rsquo;s own privacy policy.
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-gray-700 mt-2">
              <li>
                <strong>Vercel</strong> — application hosting, server-side function execution, and
                analytics (Vercel Analytics + Speed Insights, no marketing cookies). Vercel
                handles inbound requests and runs our code.{" "}
                <a
                  href="https://vercel.com/legal/privacy-policy"
                  className="text-[#8b2500] underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  Vercel privacy policy
                </a>
                .
              </li>
              <li>
                <strong>Upstash Redis</strong> — the database where saved analysis records,
                feedback responses, and the rare-disease knowledge base are persisted.{" "}
                <a
                  href="https://upstash.com/trust/privacy.pdf"
                  className="text-[#8b2500] underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  Upstash privacy policy
                </a>
                .
              </li>
              <li>
                <strong>OpenAI</strong> — large language models used in the analysis pipeline
                (triage, specialist agents, critique). Your symptom narrative and the
                generated context are sent to OpenAI to produce reasoning output. We use the
                OpenAI API, which (under OpenAI&rsquo;s current default terms) is not used to
                train OpenAI&rsquo;s models.{" "}
                <a
                  href="https://openai.com/policies/privacy-policy"
                  className="text-[#8b2500] underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  OpenAI privacy policy
                </a>
                .
              </li>
              <li>
                <strong>Anthropic</strong> — Claude models used in the evaluator, synthesizer,
                finalizer, narrative-merger stages of the analysis flow and in the synthetic
                patient generator and grading flows for our testing framework. The Anthropic API
                (under Anthropic&rsquo;s current default terms) is not used to train
                Anthropic&rsquo;s models.{" "}
                <a
                  href="https://www.anthropic.com/legal/privacy"
                  className="text-[#8b2500] underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  Anthropic privacy policy
                </a>
                .
              </li>
              <li>
                <strong>UMLS (U.S. National Library of Medicine)</strong> — used to validate
                medical terminology in the symptom-mapping step. We send the parsed medical term
                only, not the full narrative.{" "}
                <a
                  href="https://www.nlm.nih.gov/web_policies.html"
                  className="text-[#8b2500] underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  NLM privacy notice
                </a>
                .
              </li>
              <li>
                <strong>Public medical references searched for your report and by the
                assistant</strong> — when your case is analysed and your report is prepared, and
                when you ask the assistant a question, we may search PubMed (including GeneReviews chapters), ClinVar,
                LitVar and MedlinePlus (U.S. National Library of Medicine), ClinicalTrials.gov, and
                the FDA&rsquo;s drug-label database (openFDA). Each search contains only a short
                medical term, such as a condition name, a drug name, or a gene and variant. To
                judge how well cited an article is, we also send the article&rsquo;s PubMed number,
                and nothing else, to the NIH iCite service. Your narrative, age, email address and other details
                are not sent, and the request comes from our servers, not your device. Note that a
                gene variant you name is itself part of the search term.
              </li>
              <li>
                <strong>Resend</strong> — delivers account emails (password-reset links and the
                notice sent before an unused account is deleted). We send your email address and
                the text of the message. No health information is included.{" "}
                <a
                  href="https://resend.com/legal/privacy-policy"
                  className="text-[#8b2500] underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  Resend privacy policy
                </a>
                .
              </li>
              <li>
                <strong>Sentry</strong> — error monitoring. When something in SecondLook fails, a
                technical report is sent to Sentry so we can find and fix the fault: the error
                message and where in the code it happened, the page or function involved, your
                browser and device type, and the reference number of the report being prepared.
                We configure it not to send what you typed, your uploaded documents, your email
                address or cookies, not to store your IP address, and not to record your screen.
                An error message can occasionally quote a short fragment of the text being
                processed when the fault occurred.{" "}
                <a
                  href="https://sentry.io/privacy/"
                  className="text-[#8b2500] underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  Sentry privacy policy
                </a>
                .
              </li>
              <li>
                <strong>@sparticuz/chromium (release tarball)</strong> — the headless Chromium
                binary used for server-side PDF rendering is downloaded at function cold start
                from the public GitHub release of the Sparticuz/chromium project. No user data
                is sent to GitHub in this fetch.
              </li>
            </ul>
            <p className="mt-3">
              We do not use any third-party advertising network, marketing tracker, behavioral
              analytics tool, or data broker.
            </p>
          </Section>

          <Section title="6. How long we keep it">
            <ul className="list-disc pl-5 space-y-1 text-gray-700 mt-2">
              <li>
                <strong>Interviews</strong> (what you wrote and answered, what was asked, and what
                was read from documents you added): <strong>90 days</strong>, whether or not you
                went on to an analysis, then automatically deleted.
              </li>
              <li>
                <strong>Analysis records not saved to an account</strong> (patient case + analysis
                output + IP): <strong>90 days</strong>, then automatically deleted from Upstash
                Redis.
              </li>
              <li>
                <strong>Analysis records and intake answers saved to an account</strong>: kept
                until you delete the report, delete your account, or the account is deleted for
                inactivity.
              </li>
              <li>
                <strong>Assistant conversations and the information you add</strong> (including
                your answers to further questions from the AI specialists): kept with
                the report they belong to, and deleted when you delete that report or your
                account.
              </li>
              <li>
                <strong>Accounts</strong>: an account that has not been signed in to for{" "}
                <strong>12 months</strong> is deleted together with everything saved in it. We
                email a notice about 30 days before, and signing in keeps the account.
              </li>
              <li>
                <strong>Sign-in sessions</strong>: 30 days after last use.{" "}
                <strong>Password-reset links</strong>: one hour, single use.
              </li>
              <li>
                <strong>Integrative-perspective reports</strong>: kept with the analysis they were
                made from. That is 90 days without a login, and until you delete the report or
                your account with one.
              </li>
              <li>
                <strong>Consent records</strong> (that you agreed, when, and to which wording):
                up to 10 years, as evidence of consent.
              </li>
              <li>
                <strong>Usage records</strong> (which steps a browser session reached): 30 days,
                after which only daily totals are kept.
              </li>
              <li>
                <strong>Feedback survey responses</strong>: <strong>365 days</strong>, then
                automatically deleted from Upstash Redis.
              </li>
              <li>
                <strong>Operational logs</strong> (Vercel function logs): retained per
                Vercel&rsquo;s default retention (currently 30 days on the relevant plan tier).
              </li>
              <li>
                <strong>Backups and aggregate statistics</strong>: aggregate, de-identified
                metrics (e.g., &ldquo;average pipeline duration this week&rdquo;) may be retained
                longer for trend analysis. We do not retain identifiable backups.
              </li>
            </ul>
          </Section>

          <Section title="7. Sharing">
            <p>
              We share information with the third-party providers listed in Section 5 strictly to
              operate the Service. We do not sell, rent, or trade your personal information. We do
              not share it for advertising or marketing purposes. We may disclose information when
              required by law, in response to a valid legal process, or to protect the rights,
              safety, or property of HoggHealth or others.
            </p>
            <p className="mt-2">
              If we are ever involved in a merger, acquisition, financing, or sale of assets, your
              information may be transferred to a successor entity, subject to the terms of this
              policy.
            </p>
          </Section>

          <Section title="8. Security and compliance posture">
            <p>
              We follow practices aligned with the protections required by the HIPAA Privacy and
              Security Rules — including transport encryption (TLS), encryption at rest in
              Upstash, role-restricted access to administrative tooling, server-side rate
              limiting, and minimization of data sent to third-party LLM providers.
              <strong> SecondLook is not a HIPAA-covered entity, does not enter into Business
              Associate Agreements with users, and has not undergone SOC 2, HITRUST, or similar
              third-party security audit.</strong>{" "}
              You should not submit information through SecondLook that you would not be
              comfortable sharing through a non-regulated beta product.
            </p>
            <p className="mt-2">
              Passwords are stored only as a salted scrypt hash. Sign-in sessions and
              password-reset links are stored in hashed form, and resetting your password signs
              out every device. We do not currently verify email addresses at sign-up or offer
              two-factor authentication, so choose a password you do not use elsewhere.
            </p>
            <p className="mt-2">
              No system is perfectly secure. We cannot guarantee that data will not be subject to
              unauthorized access despite our practices, and you use the Service at your own risk.
            </p>
          </Section>

          <Section title="9. Your choices">
            <p>You can:</p>
            <ul className="list-disc pl-5 space-y-1 text-gray-700 mt-2">
              <li>
                <strong>Use the Service with or without a login.</strong> A login is optional; you
                can see your result without one.
              </li>
              <li>
                <strong>Download or delete your data yourself.</strong> If you have a login, the
                My reports page lets you download everything saved in your account (reports,
                assistant conversations and what you added), delete a single report, or delete the
                account and everything in it. Deletion takes effect
                immediately.
              </li>
              <li>
                <strong>Request access or deletion</strong> of the analysis records associated
                with your submissions by emailing{" "}
                <a
                  href="mailto:privacy@SecondLookDx.com"
                  className="text-[#8b2500] underline"
                >
                  privacy@SecondLookDx.com
                </a>
                . For records not saved to an account, you will need to provide enough information
                (e.g., the approximate date and time of the analysis, the IP address you used) for
                us to identify the record. During the beta this is a manual process; we will aim
                to respond within 30 days.
              </li>
              <li>
                <strong>Refuse the feedback survey</strong> — the in-product survey is dismissible
                via the X in the corner.
              </li>
              <li>
                <strong>Stop using the Service.</strong> You can leave at any time. Records you
                already submitted will remain in our infrastructure for the retention windows
                described above.
              </li>
            </ul>
            <p className="mt-2">
              If you are a California resident, you may have additional rights under the
              California Consumer Privacy Act (CCPA) as amended by the California Privacy Rights
              Act (CPRA), including the right to know, delete, and correct personal information
              and to opt out of the &ldquo;sale&rdquo; or &ldquo;sharing&rdquo; of personal
              information. We do not sell or share personal information as those terms are defined
              under the CCPA. To exercise any CCPA right, contact us at the email above.
            </p>
          </Section>

          <Section title="10. Cookies and analytics">
            <p>
              We use Vercel Analytics and Vercel Speed Insights to measure aggregate usage
              patterns and page performance. These tools use cookies and local storage to attribute
              events to a session. We do not use third-party marketing cookies, advertising
              pixels, or cross-site tracking. We do not honor &ldquo;Do Not Track&rdquo; signals
              because there is no industry-standard interpretation of them.
            </p>
            <p className="mt-2">
              If you sign in, we set one cookie that keeps you signed in for up to 30 days. Page
              scripts cannot read it, and it is not used for advertising or cross-site tracking.
            </p>
            <p className="mt-2">
              We use your browser&rsquo;s local storage and sessionStorage to keep the multi-step
              form responsive, to remember in-progress analyses, and to remember which report you
              last opened so it can be shown again in the same browser. That data lives in your
              browser only; choosing &ldquo;Start new analysis&rdquo; or clearing site data
              removes it. On a shared computer, do one of those when you finish.
            </p>
          </Section>

          <Section title="11. Children">
            <p>
              The Service is not directed to children under 18, and only an adult may create a
              login. A parent or legal guardian may enter information about their own
              child&rsquo;s health; the login belongs to that adult, who is responsible for it. We
              do not knowingly collect personal information directly from children. If you believe
              a child has submitted information
              to us, contact{" "}
              <a href="mailto:privacy@SecondLookDx.com" className="text-[#8b2500] underline">
                privacy@SecondLookDx.com
              </a>{" "}
              and we will delete it.
            </p>
          </Section>

          <Section title="12. International users">
            <p>
              The Service is hosted in the United States. If you access the Service from outside
              the United States, you understand that information you submit will be transferred to
              and stored in the United States. We do not represent that the Service is suitable or
              available for use in other jurisdictions.
            </p>
          </Section>

          <Section title="13. Changes to this Policy">
            <p>
              We may update this Privacy Policy from time to time. We will update the
              &ldquo;Effective&rdquo; date at the top of the page when we do. Material changes
              will be highlighted on the homepage or otherwise made reasonably visible.
            </p>
          </Section>

          <Section title="14. Contact">
            <p>Privacy inquiries and rights requests:</p>
            <p className="mt-2">
              <a href="mailto:privacy@SecondLookDx.com" className="text-[#8b2500] underline">
                privacy@SecondLookDx.com
              </a>
            </p>
            <p className="mt-3">
              General questions:{" "}
              <a href="mailto:support@SecondLookDx.com" className="text-[#8b2500] underline">
                support@SecondLookDx.com
              </a>
            </p>
            <p className="mt-3">
              Woggner Strategies, LLC (dba HoggHealth)
              <br />
              California, United States
            </p>
          </Section>

          <div className="mt-10 pt-6 border-t border-gray-200 flex items-center justify-between text-sm">
            <Link href="/legal/terms" className="text-[#8b2500] hover:underline">
              ← Terms of Use
            </Link>
            <Link href="/" className="text-[#8b2500] hover:underline">
              Home →
            </Link>
          </div>
        </div>
      </div>
    </Layout>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-7 text-[15px] leading-relaxed text-gray-800">
      <h2 className="text-lg font-bold text-gray-900 mb-2">{title}</h2>
      {children}
    </section>
  )
}
