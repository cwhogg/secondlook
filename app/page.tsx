import type React from "react"
import Link from "next/link"
import { AccountLink } from "@/components/account/account-link"
import {
  ArrowRight,
  Sparkles,
  BookOpen,
  Upload,
  UsersRound,
  ListOrdered,
  TestTubes,
  ClipboardCheck,
  UserPlus,
  CircleHelp,
  MessagesSquare,
  RefreshCw,
  Check,
  Clock,
  ShieldCheck,
  Download,
  Lock,
} from "lucide-react"
import { getAllContent } from "@/lib/content"

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebApplication",
      name: "SecondLook",
      url: "https://www.secondlookdx.com",
      description:
        "AI-powered symptom analysis tool that helps identify rare and complex medical conditions that general practitioners might overlook.",
      applicationCategory: "HealthApplication",
      operatingSystem: "Web",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
    },
    {
      "@type": "MedicalWebPage",
      name: "SecondLook — AI-Powered Rare Disease Diagnosis Tool",
      url: "https://www.secondlookdx.com",
      description:
        "Analyze your symptoms against thousands of rare and complex conditions. Get a second opinion powered by AI in minutes.",
      about: {
        "@type": "MedicalCondition",
        name: "Rare Diseases",
      },
      lastReviewed: new Date().toISOString().split("T")[0],
      medicalAudience: {
        "@type": "Patient",
      },
    },
    {
      "@type": "Organization",
      name: "SecondLook",
      url: "https://www.secondlookdx.com",
      logo: "https://www.secondlookdx.com/icon.svg",
    },
    {
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "What is SecondLook?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "SecondLook is an AI-powered diagnostic tool that analyzes your symptoms against thousands of rare and complex medical conditions. It helps patients who may be on a diagnostic odyssey by identifying conditions that general practitioners might overlook.",
          },
        },
        {
          "@type": "Question",
          name: "How does SecondLook work?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "SecondLook uses a multi-agent AI pipeline in which five specialist AI agents, chosen for your case from 15 possible specialties, analyze your symptoms from different medical perspectives, working from reference libraries of published criteria and guidelines for their own fields. You describe your symptoms through a guided questionnaire, and our AI compares them against a curated knowledge base of rare diseases using evidence-based diagnostic criteria.",
          },
        },
        {
          "@type": "Question",
          name: "Is SecondLook a substitute for medical advice?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "No. SecondLook provides educational information only and is not a substitute for professional medical advice, diagnosis, or treatment. Always consult with a qualified healthcare provider for medical concerns. Our reports are designed to help inform conversations with your doctor.",
          },
        },
        {
          "@type": "Question",
          name: "Is my health data secure?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "The text you enter is processed by AI models to generate your report. Without a login, it is stored securely for up to 90 days so we can debug errors and improve the pipeline. If you create a free login, your answers and reports are kept in your account until you delete them. We do not sell your data, share it for advertising, or make it accessible outside our team. See our privacy policy and FAQ for details.",
          },
        },
        {
          "@type": "Question",
          name: "How much does SecondLook cost?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "SecondLook is currently free during our early access period, including the login and the assistant. We want to make rare disease diagnostic guidance accessible to everyone while we continue to improve our platform.",
          },
        },
        {
          "@type": "Question",
          name: "Do I need an account to use SecondLook?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "A free account, with an email and a password, is the best way to use SecondLook. It keeps your answers and reports behind your password, lets you open them on any device, ask questions about your report, and add new results later. You can download or delete everything at any time. If you would rather not create one, you can still see your result.",
          },
        },
        {
          "@type": "Question",
          name: "Can I ask questions about my report?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. With a free login, the SecondLook assistant answers questions about your report. It answers from your own report and from sources it looks up for your question, such as PubMed, ClinVar, ClinicalTrials.gov and FDA drug labels, shows each source, and says when something is not established. It is educational and does not replace your doctor.",
          },
        },
      ],
    },
  ],
}

// Section header used by every section: boxed kicker, sentence-case h2, optional lede.
function SectionHead({ kicker, title, lede }: { kicker: string; title: string; lede?: string }) {
  return (
    <div className="text-center mb-8 sm:mb-12">
      <div className="inline-flex items-center gap-1.5 mb-4 px-3 py-1 bg-white border border-[#d4c5b0]">
        <span className="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#8b2500]">{kicker}</span>
      </div>
      <h2 className="font-serif text-[1.6rem] sm:text-[2.2rem] font-normal text-[#1a1a1a] leading-tight">{title}</h2>
      {lede && (
        <p className="mt-4 font-serif-body text-base sm:text-lg text-[#5a5a5a] max-w-2xl mx-auto leading-relaxed">{lede}</p>
      )}
    </div>
  )
}

// The example panels below illustrate what a visitor receives. They use one
// made-up patient and are labelled "Example"; they are not a real case.
function ExamplePanel({ title, children, shadow = true }: { title: string; children: React.ReactNode; shadow?: boolean }) {
  return (
    <div className={`bg-white border border-[#d4c5b0] font-sans text-[13px] leading-snug text-[#1a1a1a] ${shadow ? "sm:shadow-[10px_10px_0_#faf6f0,10px_10px_0_1px_#d4c5b0]" : ""}`}>
      <div className="flex justify-between gap-3 px-4 py-2.5 border-b border-[#d4c5b0]">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5a5a5a]">{title}</span>
        <span className="text-[11px] text-[#5a5a5a]">Example</span>
      </div>
      {children}
    </div>
  )
}

const EXAMPLE_LIST = [
  { name: "Myasthenia gravis", score: 85, why: "Eyelid droop and double vision that worsen through the day; chewing and arm weakness that recover with rest.", test: "Test to ask about: acetylcholine receptor antibody blood test" },
  { name: "Lambert-Eaton myasthenic syndrome", score: 35, why: "Less likely: no dry mouth, and strength does not improve with brief effort." },
  { name: "Congenital myasthenic syndrome", score: 20, why: "Less likely: began in adulthood, no family history." },
]

function ExampleReport() {
  return (
    <ExamplePanel title="Your ranked list">
      {EXAMPLE_LIST.map((d, i) => (
        <div key={d.name} className="grid grid-cols-[28px_1fr_auto] gap-3 px-4 py-3 border-b border-[#d4c5b0]">
          <div className={`w-7 h-7 grid place-items-center font-semibold ${i === 0 ? "bg-[#8b2500] text-white" : "bg-[#faf1ea] text-[#8b2500]"}`}>{i + 1}</div>
          <div className="min-w-0">
            <div className="font-serif text-base font-medium leading-tight">{d.name}</div>
            <div className="mt-1 text-[#5a5a5a]">{d.why}</div>
            {d.test && <div className="mt-2 inline-block bg-[#faf1ea] text-[#8b2500] font-medium text-xs px-2 py-1">{d.test}</div>}
          </div>
          <div className="text-right">
            <div className={`font-serif text-xl leading-none ${i === 0 ? "text-[#8b2500]" : "text-[#5a5a5a]"}`}>{d.score}%</div>
            <div className="mt-1 w-14 h-1 bg-[#eee6da] ml-auto"><div className={`h-1 ${i === 0 ? "bg-[#8b2500]" : "bg-[#c9a96e]"}`} style={{ width: `${d.score}%` }} /></div>
          </div>
        </div>
      ))}
      <div className="flex justify-between gap-3 px-4 py-2.5 text-[#5a5a5a]">
        <span>+ 7 more conditions</span>
        <span className="text-[#8b2500] font-medium underline underline-offset-4">Ask about this</span>
      </div>
    </ExamplePanel>
  )
}

function ExampleDetail() {
  return (
    <ExamplePanel title="1 · Myasthenia gravis · 85%">
      <div className="p-4">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[#8b2500] mb-1">What fits</div>
        <ul className="space-y-1">
          {["Eyelid droop and double vision, worse by evening", "Chewing and speech tire, then recover with rest", "Arm and stair weakness without pain or numbness"].map((t) => (
            <li key={t} className="flex gap-2"><Check className="h-3.5 w-3.5 mt-0.5 text-[#8b2500] flex-shrink-0" strokeWidth={2.5} /><span>{t}</span></li>
          ))}
        </ul>
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[#5a5a5a] mt-3 mb-1">Still unknown</div>
        <div className="flex gap-2"><span className="w-3.5 text-center text-[#5a5a5a] font-bold flex-shrink-0">?</span><span>No antibody test has been done yet</span></div>
        <div className="mt-3 bg-[#faf1ea] px-3 py-2.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[#8b2500] mb-0.5">Would confirm it</div>
          Acetylcholine receptor antibody blood test, ordered by a neurologist
        </div>
      </div>
    </ExamplePanel>
  )
}

function ExampleSteps() {
  const steps = [
    { t: "Ask for an acetylcholine receptor antibody blood test", done: true },
    { t: "Ask for a referral to a neurologist", done: false },
    { t: "Take the printed report to the appointment", done: false },
  ]
  return (
    <ExamplePanel title="Your next steps">
      <div className="p-4">
        <ul>
          {steps.map((s) => (
            <li key={s.t} className="grid grid-cols-[20px_1fr] gap-2.5 py-2 border-b border-[#e8ddd0] last:border-b-0">
              <span className={`w-[18px] h-[18px] mt-px border-[1.5px] grid place-items-center ${s.done ? "bg-[#8b2500] border-[#8b2500]" : "border-[#5a5a5a]"}`}>
                {s.done && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
              </span>
              <span className={s.done ? "line-through text-[#5a5a5a]" : ""}>{s.t}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 border border-[#e3b4a6] bg-[#fdf1ed] text-[#7a2410] px-3 py-2 text-[12.5px]">
          <strong>Seek urgent care</strong> for trouble breathing or swallowing.
        </div>
      </div>
    </ExamplePanel>
  )
}

function Statement({ label, muted, children, chips }: { label: string; muted?: boolean; children: React.ReactNode; chips?: string[] }) {
  return (
    <div className={`border-l-2 pl-3 mb-3 ${muted ? "border-[#9a9a9a]" : "border-[#8b2500]"}`}>
      <div className={`text-[10.5px] font-semibold uppercase tracking-[0.07em] mb-1 ${muted ? "text-[#5a5a5a]" : "text-[#8b2500]"}`}>{label}</div>
      <p className="text-[13.5px]">{children}</p>
      {chips && (
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          {chips.map((c) => (
            <span key={c} className="text-[11px] px-2 py-0.5 border border-[#d4c5b0] rounded-full text-[#5a5a5a] bg-[#f5f0eb]">{c}</span>
          ))}
        </div>
      )}
    </div>
  )
}

function ExampleAsk() {
  return (
    <ExamplePanel title="Ask your experts" shadow={false}>
      <div className="p-4">
        <div className="bg-[#faf1ea] px-3 py-2.5 mb-3">
          <strong>You added a result:</strong> acetylcholine receptor antibody test, positive.
          <div className="mt-1 text-[#8b2500] font-medium">Analysis updated · Myasthenia gravis stays first, 85% → 94%</div>
        </div>
        <div className="ml-auto w-fit max-w-[88%] bg-[#8b2500] text-white px-3.5 py-2 mb-3.5 text-sm">What does the positive result change, and what happens next?</div>
        <Statement label="About your case" chips={["Your new result", "Neurologist on your panel", "Your history"]}>
          The positive antibody test supports the condition already first on your list. Your neurologist reviewer had named it as the test that would confirm the pattern in your history: weakness that tires and recovers.
        </Statement>
        <Statement label="About the condition" chips={["PubMed · review article ↗"]}>
          Most people with generalized myasthenia gravis have these antibodies, and a chest scan is commonly done after a positive test to look at the thymus.
        </Statement>
        <Statement label="Not established" muted>
          How quickly symptoms would improve with treatment in your case. That is a question for your neurologist.
        </Statement>
        <div className="flex items-center gap-2 border border-[#d4c5b0] px-3 py-2 text-[#5a5a5a]">
          <span>Ask anything about your case…</span>
          <span className="ml-auto bg-[#8b2500] text-white text-xs font-medium px-2.5 py-1">Ask</span>
        </div>
      </div>
    </ExamplePanel>
  )
}

// What a visitor does and gets, in order, as one small strip (3 × 3 on
// phones). Steps 1–7 are the first report; 8–9 continue with the account.
const NINE_STEPS: { icon: typeof Upload; label: string; ongoing?: boolean }[] = [
  { icon: Upload, label: "You tell your story" },
  { icon: ClipboardCheck, label: "You check what was read" },
  { icon: UsersRound, label: "Five specialists chosen from 15 specialties" },
  { icon: UserPlus, label: "A free account keeps your result" },
  { icon: ListOrdered, label: "Ranked list, with the reasons" },
  { icon: CircleHelp, label: "Your answers refine it" },
  { icon: TestTubes, label: "Tests and a report for your doctor" },
  { icon: MessagesSquare, label: "Ask your experts anything", ongoing: true },
  { icon: RefreshCw, label: "New results update your analysis", ongoing: true },
]

function NineSteps() {
  return (
    <div className="bg-white border border-[#d4c5b0] px-4 sm:px-6 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#8b2500]">How it works · nine steps</div>
        <div className="flex items-center gap-1.5 font-sans text-[11px] text-[#5a5a5a]">
          <Clock className="h-3.5 w-3.5" strokeWidth={1.8} />
          First report in about 10 minutes
        </div>
      </div>
      <ol className="grid grid-cols-3 lg:grid-cols-9 gap-x-2 gap-y-5">
        {NINE_STEPS.map(({ icon: Icon, label, ongoing }, i) => (
          <li key={label} className="relative flex flex-col items-center text-center min-w-0">
            {/* connector to the next step (within a row) */}
            {i < NINE_STEPS.length - 1 && (
              <span className={`absolute top-[18px] left-[calc(50%+22px)] right-[calc(-50%+22px)] h-px bg-[#d4c5b0] ${i % 3 === 2 ? "hidden lg:block" : ""}`} aria-hidden="true" />
            )}
            <span className={`relative w-9 h-9 grid place-items-center border ${ongoing ? "bg-[#8b2500] border-[#8b2500]" : "bg-[#faf6f0] border-[#d4c5b0]"}`}>
              <Icon className={`h-4 w-4 ${ongoing ? "text-white" : "text-[#8b2500]"}`} strokeWidth={1.7} />
              <span className={`absolute -top-2 -left-2 w-4 h-4 grid place-items-center font-sans text-[9px] font-semibold ${ongoing ? "bg-white text-[#8b2500] border border-[#8b2500]" : "bg-[#8b2500] text-white"}`}>{i + 1}</span>
            </span>
            <span className={`mt-2 font-sans text-[11px] leading-tight max-w-[96px] ${ongoing ? "text-[#1a1a1a] font-medium" : "text-[#5a5a5a]"}`}>{label}</span>
          </li>
        ))}
      </ol>
      <p className="mt-5 pt-3 border-t border-[#e8ddd0] font-sans text-[11px] text-[#5a5a5a] text-center">
        Steps 1&ndash;7 are your first report. Steps 8 and 9 are there for as long as you need them, with your free account.
      </p>
    </div>
  )
}

// Gold Divider Component
function GoldDivider({ wide = false }: { wide?: boolean }) {
  return (
    <div className={`flex items-center justify-center gap-6 ${wide ? 'max-w-[1140px] px-4 sm:px-8' : 'max-w-[600px] px-4 sm:px-0'} mx-auto`}>
      <div className="flex-1 h-px bg-[#c9a96e]" />
      <div className="w-[7px] h-[7px] bg-[#c9a96e] rotate-45 flex-shrink-0" />
      <div className="flex-1 h-px bg-[#c9a96e]" />
    </div>
  )
}

function ResourcesSection() {
  const posts = getAllContent().slice(0, 3)
  if (posts.length === 0) return null

  return (
    <section className="max-w-[1140px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
      <div className="text-center mb-8 sm:mb-10">
        <div className="inline-flex items-center gap-1.5 mb-4 px-3 py-1 bg-white border border-[#d4c5b0]">
          <span className="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#8b2500]">
            Guides
          </span>
        </div>
        <h2 className="font-serif text-[1.6rem] sm:text-[2.2rem] font-normal text-[#1a1a1a] leading-tight mb-4">
          Health resources &amp; rare-disease guides
        </h2>
        <p className="font-serif-body text-base sm:text-lg text-[#5a5a5a] max-w-2xl mx-auto leading-relaxed">
          Guides on rare-disease diagnosis, navigating complex medical cases, and making the most of AI symptom checkers on your health journey.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-0">
        {posts.map((post, index) => (
          <Link
            key={post.slug}
            href={`/blog/${post.slug}`}
            className={`group p-6 ${index < posts.length - 1 ? 'md:border-r border-b md:border-b-0' : ''} border-[#d4c5b0]`}
          >
            <div className="font-serif text-[2.5rem] font-normal text-[#c9a96e] opacity-70 leading-none mb-4">
              {String(index + 1).padStart(2, '0')}
            </div>
            <h3 className="font-serif text-lg font-medium text-[#1a1a1a] mb-3 leading-snug group-hover:text-[#8b2500] transition-colors">
              {post.title}
            </h3>
            <p className="font-serif-body text-sm leading-relaxed text-[#5a5a5a]">{post.description}</p>
            <div className="mt-4 flex items-center text-[#8b2500] font-sans text-xs font-medium uppercase tracking-wide">
              <span>Read more</span>
              <ArrowRight className="h-3 w-3 ml-1 group-hover:translate-x-1 transition-transform" />
            </div>
          </Link>
        ))}
      </div>

      <div className="text-center mt-10">
        <Link
          href="/blog"
          className="inline-flex items-center gap-2 text-[#8b2500] hover:text-[#6d1d00] font-sans text-sm font-semibold uppercase tracking-wide transition-colors"
        >
          <BookOpen className="h-4 w-4" />
          <span>View all resources</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  )
}

export default function HomePage() {
  const cta =
    "inline-flex items-center gap-2 font-sans text-[0.78rem] font-semibold uppercase tracking-[0.16em] text-white bg-[#8b2500] px-7 sm:px-9 py-4 hover:bg-[#6d1d00] transition-colors"
  const sourceRef = (n: number) => (
    <a href="#sources" className="align-super text-[10px] text-[#8b2500] hover:underline ml-0.5" aria-label={`Source ${n}`}>
      [{n}]
    </a>
  )

  return (
    <div className="min-h-screen bg-[#f5f0eb]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-2 focus:left-2 focus:bg-[#8b2500] focus:text-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold"
      >
        Skip to main content
      </a>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* Navigation */}
      <nav className="border-b border-[#d4c5b0]">
        <div className="max-w-[1140px] mx-auto px-4 sm:px-8 py-4 sm:py-6 flex justify-between items-baseline">
          <Link href="/" className="font-serif text-[1.35rem] font-semibold tracking-[0.01em]">
            <span className="text-[#1a1a1a]">Second</span>
            <span className="text-[#8b2500]">Look</span>
          </Link>
          <div className="flex gap-4 sm:gap-9 items-baseline">
            <a
              href="#what-you-get"
              className="font-sans text-[0.82rem] font-medium text-[#5a5a5a] uppercase tracking-[0.03em] hover:text-[#1a1a1a] transition-colors hidden md:inline"
            >
              What you get
            </a>
            <Link
              href="/blog"
              className="font-sans text-[0.82rem] font-medium text-[#5a5a5a] uppercase tracking-[0.03em] hover:text-[#1a1a1a] transition-colors hidden sm:inline"
            >
              Resources
            </Link>
            <AccountLink className="font-sans text-[0.82rem] font-medium text-[#5a5a5a] uppercase tracking-[0.03em] hover:text-[#1a1a1a] transition-colors" />
            <Link
              href="/step-1"
              className="font-sans text-[0.82rem] font-medium text-[#8b2500] uppercase tracking-[0.03em] pb-[2px] border-b border-[#8b2500] hover:text-[#6d1d00] hover:border-[#6d1d00] transition-colors"
            >
              Start Analysis
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero: the pitch on the left, an example of what comes back on the right. */}
      <section id="main-content" className="py-8 sm:py-16 md:py-[4.5rem]">
        <div className="max-w-[1140px] mx-auto px-4 sm:px-8 grid grid-cols-1 md:grid-cols-[1.05fr_0.95fr] gap-9 md:gap-14 items-center">
          <div className="max-w-[600px] min-w-0">
            <div className="inline-flex items-center mb-4 sm:mb-5 px-3 py-1 bg-white border border-[#d4c5b0]">
              <span className="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#8b2500]">
                For symptoms no one has explained
              </span>
            </div>

            <h1 className="font-serif text-[2rem] sm:text-[2.6rem] md:text-[3.1rem] font-normal leading-[1.12] text-[#1a1a1a] mb-4 sm:mb-6 tracking-[-0.01em]">
              Still no answer to your medical mystery? Take a <em className="text-[#8b2500]">second look.</em>
            </h1>

            <p className="font-serif-body text-base sm:text-lg leading-[1.6] sm:leading-[1.75] text-[#5a5a5a] mb-6 sm:mb-8 max-w-[520px]">
              Tell SecondLook what has been happening. In about ten minutes it returns a ranked list of rare and complex conditions that fit your story, the test that would confirm or rule out each one, and a panel of AI specialists you can keep asking as your case moves on.
            </p>

            <Link href="/step-1" data-primary-cta className={cta}>
              <Sparkles className="h-4 w-4" />
              <span>Get Your Analysis &mdash; Free</span>
              <ArrowRight className="h-4 w-4" />
            </Link>

            <div className="mt-3 sm:mt-5 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4">
              <span className="font-sans text-[0.72rem] text-[#777] tracking-[0.02em]">
                About 10 minutes. Free during early access.
              </span>
              <Link
                href="/faq"
                className="font-sans text-[0.72rem] text-[#8b2500] tracking-[0.02em] underline underline-offset-2 hover:text-[#6d1d00] transition-colors"
              >
                Have questions? Read the FAQ &rarr;
              </Link>
            </div>

            <p className="mt-5 pt-4 border-t border-[#d4c5b0] font-serif-body italic text-sm text-[#5a5a5a] max-w-[500px]">
              SecondLook does not diagnose. It gives you and your doctor something specific to test.
            </p>
          </div>

          <div className="min-w-0 md:pr-3">
            <ExampleReport />
          </div>
        </div>
      </section>

      {/* Proof: the three measured outcomes, directly under the hero. */}
      <section className="py-7 sm:py-9 bg-[#faf6f0] border-y border-[#d4c5b0]">
        <div className="max-w-[1140px] mx-auto px-4 sm:px-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 md:gap-0">
            {[
              { n: "over 40%", t: "of cases: the correct diagnosis is the top suggestion." },
              { n: "6 in 10", t: "get the diagnosis, or the single test that would confirm it." },
              { n: "8 in 10", t: "would reach an answer within the top 5 recommended tests." },
            ].map((s, i) => (
              <div key={s.n} className={`min-w-0 ${i > 0 ? "md:border-l md:border-[#d4c5b0] md:pl-7" : ""} md:pr-7`}>
                <div className="font-serif text-[2rem] sm:text-[2.5rem] leading-none text-[#8b2500] mb-1.5">{s.n}</div>
                <div className="font-serif-body text-sm sm:text-[15px] text-[#5a5a5a] leading-snug">{s.t}</div>
              </div>
            ))}
          </div>
          <p className="mt-6 font-serif-body text-center text-sm text-[#5a5a5a] leading-relaxed">
            <span className="font-serif italic text-[#8b2500]">Validated</span> against Phenopacket2Prompt &mdash; the same rare-disease research benchmark used in{" "}
            <em>Nature Biotechnology</em>
            {sourceRef(1)} and <em>European Journal of Human Genetics</em>
            {sourceRef(2)}.
          </p>
        </div>
      </section>

      {/* What you get: the report, the plan, then the specialists you can keep asking. */}
      <section id="what-you-get" className="py-12 sm:py-20 scroll-mt-4">
        <div className="max-w-[1140px] mx-auto px-4 sm:px-8">
          <SectionHead
            kicker="What you get"
            title="From your story to a plan you can act on"
            lede="A ranked list, the tests that would settle it, and specialists who stay on your case."
          />

          {[
            {
              num: "I",
              tag: "In about 10 minutes",
              title: "A ranked list, with the reasons",
              body: "Five AI specialists, chosen for your case from 15 possible specialties and working from reference libraries of their fields’ published criteria and guidelines, review your story against more than 9,000 rare-disease profiles and published diagnostic criteria. You see up to ten conditions in order, each with a score, what fits and what is still unknown. A few yes-or-no questions then sharpen the ranking.",
              panel: <ExampleDetail />,
            },
            {
              num: "II",
              tag: "In your report",
              title: "The test that would settle it",
              body: "For each condition: the test that would confirm it or rule it out, the kind of specialist to see, and the signs that mean urgent care. Print the report or save it as a PDF and take it to your appointment.",
              panel: <ExampleSteps />,
            },
          ].map((r) => (
            <div key={r.num} className="grid grid-cols-1 md:grid-cols-[56px_1fr_1fr] gap-4 md:gap-10 items-center py-8 sm:py-10 border-t border-[#d4c5b0]">
              <div className="font-serif text-2xl sm:text-[2.1rem] text-[#c9a96e] md:self-start leading-none">{r.num}</div>
              <div className="min-w-0">
                <div className="font-sans text-[11px] font-semibold uppercase tracking-[0.07em] text-[#6d4c30] mb-2">{r.tag}</div>
                <h3 className="font-serif text-xl sm:text-[1.45rem] font-medium text-[#1a1a1a] leading-tight mb-2.5">{r.title}</h3>
                <p className="font-serif-body text-[15px] sm:text-base text-[#5a5a5a] leading-[1.7]">{r.body}</p>
              </div>
              <div className="min-w-0 md:pr-3">{r.panel}</div>
            </div>
          ))}

          {/* Ask your experts: the assistant, context and updates in one panel. */}
          <div className="mt-2 border border-[#d4c5b0] border-t-2 border-t-[#8b2500] bg-white grid grid-cols-1 md:grid-cols-2">
            <div className="p-6 sm:p-9 min-w-0">
              <div className="flex items-baseline gap-4 mb-3">
                <span className="font-serif text-2xl sm:text-[2.1rem] text-[#c9a96e] leading-none">III</span>
                <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.07em] text-[#8b2500]">With your free account</span>
              </div>
              <h3 className="font-serif text-[1.6rem] sm:text-[2rem] font-normal text-[#1a1a1a] leading-tight mb-3">
                Ask your experts anything
              </h3>
              <p className="font-serif-body text-[15px] sm:text-base text-[#5a5a5a] leading-[1.7] mb-5">
                The report is the start. The SecondLook assistant has everything the specialists found on your case, so you can keep asking: why this condition is first, what a test involves, what a new result means.
              </p>
              <ul className="space-y-4">
                {[
                  { h: "Answers that know your case", p: "It works from your history, your ranked list and what each specialist on your panel found. You never explain yourself twice." },
                  { h: "A source on every answer", p: "Facts about a condition, test or treatment are looked up for your question in PubMed, ClinVar, ClinicalTrials.gov and FDA drug labels, and linked. When nothing settles a question, it says so." },
                  { h: "New results folded in", p: "Add a test result or a change in symptoms. SecondLook updates the analysis, shows what moved, and answers from the new picture." },
                ].map((x) => (
                  <li key={x.h} className="grid grid-cols-[20px_1fr] gap-3">
                    <Check className="h-4 w-4 mt-1 text-[#8b2500]" strokeWidth={2.5} />
                    <div>
                      <div className="font-serif text-[1.05rem] font-medium text-[#1a1a1a] leading-snug">{x.h}</div>
                      <p className="font-serif-body text-sm sm:text-[15px] text-[#5a5a5a] leading-relaxed">{x.p}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="p-4 sm:p-7 bg-[#faf6f0] border-t md:border-t-0 md:border-l border-[#d4c5b0] min-w-0 flex items-center">
              <div className="w-full"><ExampleAsk /></div>
            </div>
          </div>
        </div>
      </section>

      {/* How SecondLook compares + the nine steps, small. */}
      <section className="py-12 sm:py-16 bg-[#faf6f0] border-y border-[#d4c5b0]">
        <div className="max-w-[1000px] mx-auto px-4 sm:px-8">
          <SectionHead
            kicker="How SecondLook compares"
            title="Already asked ChatGPT or Claude?"
            lede="A chatbot gives one answer from one model. SecondLook is a diagnostic pipeline built for rare disease."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6 sm:mb-8">
            {[
              { h: "Five specialists, chosen from 15 specialties", p: "A geneticist and a general internist review every case. The other three are the specialties, out of 15 possible, that best match your symptoms. Each reviews your case separately." },
              { h: "Specialists that know their own field", p: "A real specialist works from the criteria, guidelines and tests of their field, and looks things up. So do these: all but the general internist have a reference library built from published medical sources, with every statement checked against its source, and can search disease profiles and the literature as they review your case." },
              { h: "Scored against diagnostic criteria", p: "Each candidate is checked against published criteria for that condition, not ranked by how confident a model sounds." },
              { h: "Challenged before it reaches you", p: "A separate model critiques the ranking, and the list is revised before your report is written." },
            ].map((x) => (
              <div key={x.h} className="bg-white border border-[#d4c5b0] p-5 sm:p-6 min-w-0">
                <div className="font-serif text-lg text-[#8b2500] leading-snug mb-2">{x.h}</div>
                <p className="font-serif-body text-sm text-[#5a5a5a] leading-relaxed">{x.p}</p>
              </div>
            ))}
          </div>
          <NineSteps />
        </div>
      </section>

      {/* Who this is for */}
      <section className="py-12 sm:py-16">
        <div className="max-w-[900px] mx-auto px-4 sm:px-8">
          <SectionHead kicker="Who it&rsquo;s for" title="Built for the people still looking" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { h: "Undiagnosed adults", p: "You’ve seen multiple specialists over months or years and still don’t have an answer that fits." },
              { h: "Parents navigating a child’s illness", p: "Your child has symptoms no one seems to connect. You’re looking for a way to think through the possibilities." },
              { h: "A diagnosis that doesn’t feel right", p: "You have a diagnosis, but symptoms it doesn’t explain. You want a second look at the picture." },
            ].map((x) => (
              <div key={x.h} className="bg-white border border-[#d4c5b0] p-5 sm:p-6">
                <div className="font-serif text-lg text-[#8b2500] mb-2">{x.h}</div>
                <p className="font-serif-body text-sm text-[#5a5a5a] leading-relaxed">{x.p}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Your account */}
      <section className="py-12 sm:py-16 bg-white border-y border-[#e5ddd3]">
        <div className="max-w-[960px] mx-auto px-4 sm:px-8">
          <SectionHead
            kicker="Your account"
            title="Your case, kept safe in a free account"
            lede="When your analysis is ready, SecondLook asks for an email and a password. That is all it takes to keep your case."
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
            {[
              { icon: Lock, h: "Behind your password", p: "Your answers and reports are saved to your account, not left in one browser. Open them on any device before an appointment." },
              { icon: Download, h: "Yours to control", p: "Download everything, or delete a report or your whole account, whenever you like." },
              { icon: ShieldCheck, h: "Never sold", p: "SecondLook does not sell your data or share it for advertising." },
            ].map(({ icon: Icon, h, p }) => (
              <div key={h} className="bg-[#fdfbf8] border border-[#d4c5b0] p-5 sm:p-6">
                <Icon className="h-5 w-5 text-[#8b2500] mb-3" strokeWidth={1.7} />
                <h3 className="font-serif text-lg sm:text-xl text-[#1a1a1a] mb-2">{h}</h3>
                <p className="font-serif-body text-sm sm:text-base text-[#5a5a5a] leading-relaxed">{p}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 text-center font-sans text-[0.78rem] text-[#777] tracking-[0.01em]">
            Not ready to create one? You can still see your result.
          </p>

          <div className="mt-8 sm:mt-10 flex justify-center">
            <div className="w-full max-w-[720px] border border-amber-200 bg-amber-50/60 px-5 py-4 flex items-start gap-3">
              <Sparkles className="h-5 w-5 text-amber-700 flex-shrink-0 mt-0.5" strokeWidth={1.8} />
              <p className="font-serif-body text-sm sm:text-base text-[#5a5a5a] leading-relaxed">
                <span className="font-medium text-[#1a1a1a]">Optional whole-person view.</span>{" "}
                Alongside your clinical list, you can add an integrative-medicine perspective: functional-medicine, naturopathic, TCM, Ayurvedic and mind-body practitioners review your case in their own frameworks. Complementary to your clinical answer, never a replacement.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Resources Section */}
      <ResourcesSection />

      <div className="py-6">
        <GoldDivider />
      </div>

      {/* Final CTA + medical notice */}
      <section className="py-12 sm:py-[4.5rem] text-center">
        <div className="max-w-[560px] mx-auto px-4 sm:px-8">
          <h2 className="font-serif text-[1.5rem] sm:text-[2rem] font-normal text-[#1a1a1a] mb-4 leading-snug">
            You&rsquo;ve carried this long enough.
          </h2>
          <p className="font-serif-body text-[1.05rem] text-[#5a5a5a] leading-relaxed mb-9">
            Ten minutes for a ranked list of what might be going on, the tests that could confirm it, and specialists you can keep asking. Free while SecondLook is in early access.
          </p>
          <Link href="/step-1" data-primary-cta className={cta}>
            <Sparkles className="h-4 w-4" />
            <span>Get Your Analysis &mdash; Free</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="max-w-[700px] mx-auto px-4 sm:px-8 mt-12">
          <div className="border border-[#d4c5b0] border-t-2 border-t-[#8b2500] bg-white px-6 py-5 text-left">
            <h3 className="font-serif text-base font-medium text-[#1a1a1a] mb-1.5">Important medical notice</h3>
            <p className="font-serif-body text-[0.88rem] leading-[1.7] text-[#5a5a5a]">
              <strong className="text-[#8b2500]">This analysis is AI-generated</strong> and is for educational purposes only. It does not replace professional medical advice, diagnosis, or treatment. Always consult with qualified healthcare providers for medical decisions, especially before acting on any AI-suggested diagnosis or test.
            </p>
          </div>
        </div>
      </section>

      {/* Sources and methodology, linked from the proof band. */}
      <section
        id="sources"
        aria-label="Sources"
        className="max-w-[1000px] mx-auto px-4 sm:px-8 py-8 sm:py-10 scroll-mt-8"
      >
        <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#6d4c30] mb-3">
          Sources
        </div>
        <ol className="font-serif-body text-xs sm:text-[13px] leading-relaxed text-[#5a5a5a] space-y-2 list-decimal pl-5">
          <li>
            Jacobsen JOB, Baudis M, Baynam GS, et al. (2022).{" "}
            <em>The GA4GH Phenopacket schema defines a computable representation of clinical data.</em>{" "}
            Nature Biotechnology 40(6):817&ndash;820.{" "}
            <a
              href="https://doi.org/10.1038/s41587-022-01357-4"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#8b2500] hover:underline"
            >
              doi:10.1038/s41587-022-01357-4
            </a>
            .
          </li>
          <li>
            Robinson PN, et al. (2026).{" "}
            <em>Evaluation of large language models on rare-disease diagnosis using the Phenopacket2Prompt benchmark.</em>{" "}
            European Journal of Human Genetics. Benchmark data:{" "}
            <a
              href="https://doi.org/10.5281/zenodo.15065293"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#8b2500] hover:underline"
            >
              doi:10.5281/zenodo.15065293
            </a>
            .
          </li>
        </ol>
        <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#6d4c30] mt-6 mb-2">
          Methodology
        </div>
        <ul className="font-serif-body text-[11px] sm:text-xs leading-relaxed text-[#8b7355] space-y-1.5 list-disc pl-5 max-w-[820px]">
          <li>
            Top-suggestion accuracy (over 40%) measured on a random sample of Phenopacket2Prompt cases (n=29). Independently re-verified across a larger 96-case random sample, where SecondLook achieves 34% under the strictest paper-faithful Mondo grading.
          </li>
          <li>
            &ldquo;One test to the answer&rdquo; and &ldquo;five tests to the answer&rdquo; measured on 96 random Phenopacket2Prompt cases. A test counts as confirmatory when a positive result would definitively establish the diagnosis under expert clinical judgment.
          </li>
          <li>
            Phenopacket2Prompt is a public benchmark of 9,587 published rare-disease case reports with verified ground-truth diagnoses, used in peer-reviewed research (Robinson et al., <em>European Journal of Human Genetics</em>, 2026).
          </li>
          <li>
            The example panels on this page use a made-up patient to show the form of a report. They are not a real case, and the percentages in them are illustrative.
          </li>
        </ul>
      </section>

      {/* Divider */}
      <div className="pb-2">
        <GoldDivider wide />
      </div>

      {/* Footer */}
      <footer className="border-t border-[#d4c5b0] pt-8 sm:pt-10 pb-8">
        <div className="max-w-[1140px] mx-auto px-4 sm:px-8">
          {/* Top Row */}
          <div className="flex flex-col md:flex-row justify-between items-start md:items-baseline gap-4 mb-3">
            <div className="flex flex-col md:flex-row items-start md:items-baseline gap-2 md:gap-8">
              <Link href="/" className="font-serif text-base font-semibold">
                <span className="text-[#1a1a1a]">Second</span>
                <span className="text-[#8b2500]">Look</span>
              </Link>
              <span className="font-serif-body text-[0.8rem] text-[#999] italic">
                Rare disease diagnostic guidance
              </span>
            </div>
            <div className="font-sans text-[0.7rem] text-[#999] tracking-[0.02em]">
              &copy; 2026 SecondLook
            </div>
          </div>

          {/* Links */}
          <div className="flex flex-wrap gap-x-7 gap-y-2 mt-3">
            <Link href="/how-it-works" className="font-sans text-[0.7rem] text-[#999] uppercase tracking-[0.04em] hover:text-[#5a5a5a] transition-colors">
              How it works
            </Link>
            <Link href="/methodology" className="font-sans text-[0.7rem] text-[#999] uppercase tracking-[0.04em] hover:text-[#5a5a5a] transition-colors">
              Methodology
            </Link>
            <Link href="/compare" className="font-sans text-[0.7rem] text-[#999] uppercase tracking-[0.04em] hover:text-[#5a5a5a] transition-colors">
              Compare
            </Link>
            <Link href="/about" className="font-sans text-[0.7rem] text-[#999] uppercase tracking-[0.04em] hover:text-[#5a5a5a] transition-colors">
              About
            </Link>
            <Link href="/faq" className="font-sans text-[0.7rem] text-[#999] uppercase tracking-[0.04em] hover:text-[#5a5a5a] transition-colors">
              FAQ
            </Link>
            <Link href="/legal/privacy" className="font-sans text-[0.7rem] text-[#999] uppercase tracking-[0.04em] hover:text-[#5a5a5a] transition-colors">
              Privacy
            </Link>
            <Link href="/legal/terms" className="font-sans text-[0.7rem] text-[#999] uppercase tracking-[0.04em] hover:text-[#5a5a5a] transition-colors">
              Terms
            </Link>
            <Link href="/blog" className="font-sans text-[0.7rem] text-[#999] uppercase tracking-[0.04em] hover:text-[#5a5a5a] transition-colors">
              Resources
            </Link>
          </div>

          {/* Bottom Rule & Fine Print */}
          <div className="w-full h-px bg-[#e5ddd3] my-5" />
          <p className="font-serif-body text-[0.72rem] text-[#b0a898] leading-relaxed max-w-[620px]">
            SecondLook provides educational information only and is not a substitute for professional medical advice. Always consult with a qualified healthcare provider for medical concerns.
          </p>
        </div>
      </footer>
    </div>
  )
}
