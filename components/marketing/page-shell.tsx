import Link from "next/link"
import { ArrowRight, ChevronRight, Sparkles } from "lucide-react"

/**
 * Shared frame for the pages that describe the product itself
 * (/how-it-works, /methodology, /about, /compare). Same editorial look as the
 * homepage and FAQ. Each page is written as questions with a short direct
 * answer first, so a reader, a search engine or an AI assistant can lift one
 * section and have it make sense on its own.
 */

const SITE = "https://www.secondlookdx.com"

export const FOOTER_LINKS: Array<{ href: string; label: string }> = [
  { href: "/how-it-works", label: "How it works" },
  { href: "/methodology", label: "Methodology" },
  { href: "/compare", label: "Compare" },
  { href: "/about", label: "About" },
  { href: "/faq", label: "FAQ" },
  { href: "/blog", label: "Resources" },
  { href: "/legal/privacy", label: "Privacy" },
  { href: "/legal/terms", label: "Terms" },
]

export interface PageSection {
  /** Used as the anchor, and in the page's structured data. */
  id: string
  /** The question this section answers, as a person would ask it. */
  question: string
  /** The answer in one to three plain sentences. Shown first, and used as the structured-data answer. */
  answer: string
  /** Detail under the answer. */
  body?: React.ReactNode
}

/** FAQPage + WebPage structured data built from the page's own sections. */
export function pageJsonLd(opts: { path: string; title: string; description: string; sections: PageSection[]; updated: string }) {
  const url = `${SITE}${opts.path}`
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": url,
        url,
        name: opts.title,
        description: opts.description,
        dateModified: opts.updated,
        isPartOf: { "@type": "WebSite", name: "SecondLook", url: SITE },
        publisher: { "@type": "Organization", name: "SecondLook", url: SITE, logo: `${SITE}/icon.svg` },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: SITE },
          { "@type": "ListItem", position: 2, name: opts.title, item: url },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: opts.sections.map((s) => ({
          "@type": "Question",
          name: s.question,
          acceptedAnswer: { "@type": "Answer", text: s.answer },
        })),
      },
    ],
  }
}

export function MarketingPage({
  crumb,
  kicker,
  title,
  lede,
  updated,
  sections,
  jsonLd,
  children,
}: {
  crumb: string
  kicker: string
  title: string
  lede: string
  /** "December 2026": when the page's facts were last checked. */
  updated: string
  sections: PageSection[]
  jsonLd: object
  /** Rendered after the sections (sources, a closing note). */
  children?: React.ReactNode
}) {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="min-h-screen bg-white">
        <header className="border-b border-[#d4c5b0] bg-[#faf6f0]">
          <div className="max-w-[1140px] mx-auto px-4 sm:px-8 py-4 sm:py-5 flex items-center justify-between">
            <Link href="/" className="font-serif text-[1.35rem] font-semibold tracking-[0.01em]">
              <span className="text-[#1a1a1a]">Second</span>
              <span className="text-[#8b2500]">Look</span>
            </Link>
            <Link
              href="/step-1"
              className="inline-flex items-center gap-2 font-sans text-[0.7rem] sm:text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-white bg-[#8b2500] px-4 sm:px-5 py-2 sm:py-2.5 hover:bg-[#6d1d00] transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Start my case</span>
              <span className="sm:hidden">Start</span>
            </Link>
          </div>
        </header>

        <nav aria-label="Breadcrumb" className="max-w-[1140px] mx-auto px-4 sm:px-8 pt-6">
          <ol className="flex items-center gap-1.5 text-sm">
            <li>
              <Link href="/" className="font-sans text-[11px] uppercase tracking-[0.12em] text-[#8b7355] hover:text-[#8b2500]">
                Home
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="h-3.5 w-3.5 text-[#c9a96e]" />
            </li>
            <li>
              <span className="font-sans text-[11px] uppercase tracking-[0.12em] text-[#8b2500]">{crumb}</span>
            </li>
          </ol>
        </nav>

        <main id="main-content">
          <section className="max-w-[1140px] mx-auto px-4 sm:px-8 pt-8 sm:pt-12 pb-8 sm:pb-12">
            <div className="max-w-[760px]">
              <div className="inline-flex items-center gap-1.5 mb-4 px-3 py-1 bg-white border border-[#d4c5b0]">
                <span className="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#8b2500]">{kicker}</span>
              </div>
              <h1 className="font-serif text-[2rem] sm:text-[2.6rem] font-normal leading-[1.14] text-[#1a1a1a] mb-4 sm:mb-6 tracking-[-0.01em]">
                {title}
              </h1>
              <p className="font-serif-body text-base sm:text-lg leading-[1.7] text-[#5a5a5a]">{lede}</p>
              <p className="mt-4 font-sans text-[11px] uppercase tracking-[0.12em] text-[#8b7355]">Last reviewed {updated}</p>
            </div>
          </section>

          <section className="max-w-[1140px] mx-auto px-4 sm:px-8 pb-12 sm:pb-16">
            <div className="max-w-[760px] space-y-10 sm:space-y-12">
              {sections.map((s) => (
                <section key={s.id} id={s.id} className="scroll-mt-6 min-w-0">
                  <h2 className="font-serif text-[1.4rem] sm:text-[1.7rem] font-normal text-[#1a1a1a] leading-tight pb-3 mb-4 border-b border-[#d4c5b0]">
                    {s.question}
                  </h2>
                  <p className="font-serif-body text-[15px] sm:text-base text-[#1a1a1a] leading-[1.75]">{s.answer}</p>
                  {s.body && (
                    <div className="mt-4 space-y-4 font-serif-body text-sm sm:text-[15px] text-[#5a5a5a] leading-[1.75]">{s.body}</div>
                  )}
                </section>
              ))}
              {children}
            </div>
          </section>

          <section className="bg-[#faf6f0] border-y border-[#d4c5b0]">
            <div className="max-w-[1140px] mx-auto px-4 sm:px-8 py-10 sm:py-12">
              <div className="max-w-[760px]">
                <h2 className="font-serif text-[1.4rem] sm:text-[1.7rem] font-normal text-[#1a1a1a] leading-tight mb-3">
                  Still looking for an answer?
                </h2>
                <p className="font-serif-body text-[15px] sm:text-base text-[#5a5a5a] leading-[1.7] mb-5">
                  Tell SecondLook what has been happening. The analysis takes about ten minutes and is free during early access. It does
                  not diagnose: it gives you and your doctor something specific to discuss and test.
                </p>
                <Link
                  href="/step-1"
                  className="inline-flex items-center gap-2 font-sans text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-white bg-[#8b2500] px-5 py-3 hover:bg-[#6d1d00] transition-colors"
                >
                  Start my case
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </section>
        </main>

        <SiteFooter />
      </div>
    </>
  )
}

export function SiteFooter() {
  return (
    <footer className="border-t border-[#d4c5b0] pt-8 sm:pt-10 pb-8">
      <div className="max-w-[1140px] mx-auto px-4 sm:px-8">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-baseline gap-4 mb-3">
          <div className="flex flex-col md:flex-row items-start md:items-baseline gap-2 md:gap-8">
            <Link href="/" className="font-serif text-base font-semibold">
              <span className="text-[#1a1a1a]">Second</span>
              <span className="text-[#8b2500]">Look</span>
            </Link>
            <span className="font-serif-body text-[0.8rem] text-[#999] italic">Rare disease diagnostic guidance</span>
          </div>
          <div className="font-sans text-[0.7rem] text-[#999] tracking-[0.02em]">&copy; 2026 SecondLook</div>
        </div>
        <div className="flex flex-wrap gap-x-7 gap-y-2 mt-3">
          {FOOTER_LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="font-sans text-[0.7rem] text-[#999] uppercase tracking-[0.04em] hover:text-[#5a5a5a] transition-colors"
            >
              {l.label}
            </Link>
          ))}
        </div>
        <div className="w-full h-px bg-[#e5ddd3] my-5" />
        <p className="font-serif-body text-[0.72rem] text-[#b0a898] leading-relaxed max-w-[620px]">
          SecondLook provides educational information only and is not a substitute for professional medical advice. Always consult
          with a qualified healthcare provider for medical concerns.
        </p>
      </div>
    </footer>
  )
}

/** Bulleted list in the page's body style. */
export function Bullets({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="list-disc pl-5 space-y-2">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  )
}

/** Numbered steps in the page's body style. */
export function Steps({ items }: { items: Array<{ title: string; text: string }> }) {
  return (
    <ol className="space-y-3">
      {items.map((item, i) => (
        <li key={item.title} className="grid grid-cols-[28px_1fr] gap-3">
          <span className="w-6 h-6 mt-0.5 grid place-items-center bg-[#8b2500] text-white font-sans text-[11px] font-semibold">{i + 1}</span>
          <span>
            <span className="font-medium text-[#1a1a1a]">{item.title}.</span> {item.text}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** A table that scrolls inside its own box on a phone. */
export function FactTable({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto border border-[#d4c5b0]">
      <table className="w-full text-left text-sm min-w-[520px]">
        <thead className="bg-[#faf6f0] border-b border-[#d4c5b0]">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-3 py-2.5 font-sans text-[11px] font-semibold uppercase tracking-wider text-[#6d4c30] align-bottom">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-[#e8ddd0] last:border-b-0 align-top">
              {row.map((cell, j) => (
                <td key={j} className={`px-3 py-2.5 ${j === 0 ? "text-[#1a1a1a] font-medium" : "text-[#5a5a5a]"}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  const external = href.startsWith("http") || href.startsWith("mailto:")
  return external ? (
    <a href={href} className="text-[#8b2500] underline underline-offset-2" target={href.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer">
      {children}
    </a>
  ) : (
    <Link href={href} className="text-[#8b2500] underline underline-offset-2">
      {children}
    </Link>
  )
}
