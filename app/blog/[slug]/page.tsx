import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, ArrowRight, ShieldCheck } from "lucide-react"
import { getAllContent, getContentBySlug } from "@/lib/content"
import { markdownToHtml } from "@/lib/markdown"

export function generateStaticParams() {
  const content = getAllContent()
  return content.map((piece) => ({ slug: piece.slug }))
}

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const piece = getContentBySlug(params.slug)
  if (!piece) return { title: "Not Found" }

  return {
    title: piece.title,
    description: piece.description,
    keywords: piece.targetKeywords,
    alternates: {
      canonical: `/blog/${params.slug}`,
    },
    openGraph: {
      title: piece.title,
      description: piece.description,
      type: "article",
      publishedTime: piece.date,
      modifiedTime: piece.lastModified,
    },
    twitter: {
      card: "summary_large_image",
      title: piece.title,
      description: piece.description,
    },
  }
}

function buildJsonLd(piece: {
  title: string
  description: string
  date: string
  lastModified: string
  type: string
  slug: string
  content: string
  author: string
  authorTitle?: string
  reviewedBy?: string
  reviewerTitle?: string
  reviewedDate?: string
}) {
  const siteUrl = "https://www.secondlookdx.com"
  const url = `${siteUrl}/blog/${piece.slug}`

  if (piece.type === "faq") {
    const lines = piece.content.split("\n")
    const faqEntries: { question: string; answer: string }[] = []
    let currentQuestion = ""
    let currentAnswer: string[] = []

    for (const line of lines) {
      const headingMatch = line.match(/^#{2,3}\s+(.+)/)
      if (headingMatch) {
        if (currentQuestion && currentAnswer.length > 0) {
          faqEntries.push({
            question: currentQuestion,
            answer: currentAnswer.join(" ").trim(),
          })
        }
        currentQuestion = headingMatch[1]
        currentAnswer = []
      } else if (currentQuestion && line.trim()) {
        currentAnswer.push(line.replace(/[*_`#]/g, "").trim())
      }
    }
    if (currentQuestion && currentAnswer.length > 0) {
      faqEntries.push({
        question: currentQuestion,
        answer: currentAnswer.join(" ").trim(),
      })
    }

    return {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      name: piece.title,
      description: piece.description,
      url,
      mainEntity: faqEntries.map((entry) => ({
        "@type": "Question",
        name: entry.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: entry.answer,
        },
      })),
    }
  }

  // A named author with a title is modeled as a credited Person (the E-E-A-T
  // signal Google wants for health content); otherwise org authorship.
  const authorNode = piece.authorTitle
    ? { "@type": "Person", name: piece.author, jobTitle: piece.authorTitle }
    : { "@type": "Organization", name: piece.author, url: siteUrl }

  const publisher = {
    "@type": "Organization",
    name: "SecondLook",
    url: siteUrl,
    logo: { "@type": "ImageObject", url: `${siteUrl}/apple-icon.png` },
  }

  // For medical content, a MedicalWebPage node carrying reviewedBy +
  // lastReviewed is the schema-correct place for the review signal; fall
  // back to a plain WebPage when the post hasn't been reviewed.
  const pageNode: Record<string, unknown> = piece.reviewedBy
    ? {
        "@type": "MedicalWebPage",
        "@id": url,
        url,
        lastReviewed: piece.reviewedDate || piece.lastModified,
        reviewedBy: {
          "@type": "Person",
          name: piece.reviewedBy,
          ...(piece.reviewerTitle ? { jobTitle: piece.reviewerTitle } : {}),
        },
      }
    : { "@type": "WebPage", "@id": url, url }

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: piece.title,
        description: piece.description,
        url,
        image: `${siteUrl}/blog/${piece.slug}/opengraph-image`,
        datePublished: piece.date,
        dateModified: piece.lastModified,
        author: authorNode,
        publisher,
        mainEntityOfPage: { "@id": url },
      },
      pageNode,
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
          { "@type": "ListItem", position: 2, name: "Resources", item: `${siteUrl}/blog` },
          { "@type": "ListItem", position: 3, name: piece.title },
        ],
      },
    ],
  }
}

export default async function BlogPostPage({ params }: { params: { slug: string } }) {
  const piece = getContentBySlug(params.slug)
  if (!piece) notFound()

  const htmlContent = await markdownToHtml(piece.content)
  const jsonLd = buildJsonLd(piece)

  // Get related resources: same type first, then others, excluding current
  const allContent = getAllContent().filter((p) => p.slug !== piece.slug)
  const sameType = allContent.filter((p) => p.type === piece.type)
  const otherType = allContent.filter((p) => p.type !== piece.type)
  const related = [...sameType, ...otherType].slice(0, 3)

  return (
    <div className="min-h-screen bg-[#f5f0eb]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex items-center justify-between">
        <Link href="/" className="text-xl font-bold text-[#8b2500]">
          SecondLook
        </Link>
        <div className="flex items-center gap-4">
          <Link href="/blog" className="text-sm font-medium text-gray-600 hover:text-[#8b2500] transition-colors py-2 px-1">
            Resources
          </Link>
          <Link
            href="/start"
            className="bg-[#8b2500] hover:bg-[#6d1d00] text-white px-5 py-2.5 rounded-none text-sm font-semibold hover:shadow-md transition-all"
          >
            Start my case
          </Link>
        </div>
      </nav>

      <article className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-20">
        <Link
          href="/blog"
          className="inline-flex items-center text-sm text-gray-500 hover:text-gray-700 transition-colors mb-8 py-2"
        >
          <ArrowLeft className="h-4 w-4 mr-1" />
          Back to Resources
        </Link>

        <header className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <span
              className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-medium ${
                piece.type === "blog"
                  ? "bg-blue-100 text-blue-700"
                  : piece.type === "faq"
                    ? "bg-emerald-100 text-emerald-700"
                    : piece.type === "landing-page"
                      ? "bg-amber-100 text-amber-700"
                      : "bg-[#faf6f0] text-[#8b2500]"
              }`}
            >
              {piece.type === "blog" ? "Article" : piece.type === "faq" ? "FAQ" : piece.type === "landing-page" ? "Guide" : "Comparison"}
            </span>
            <time className="text-sm text-gray-400" dateTime={piece.date}>
              {new Date(piece.date).toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </time>
            {piece.lastModified !== piece.date && (
              <span className="text-sm text-gray-400">
                · Updated <time dateTime={piece.lastModified}>
                  {new Date(piece.lastModified).toLocaleDateString("en-US", {
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
                </time>
              </span>
            )}
            <span className="text-sm text-gray-500">
              · By {piece.author}
              {piece.authorTitle && <span className="text-gray-400">, {piece.authorTitle}</span>}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-5xl font-bold leading-tight mb-4">
            <span className="text-[#1a1a1a]">
              {piece.title}
            </span>
          </h1>
          {piece.description && (
            <p className="text-xl text-gray-600 leading-relaxed">{piece.description}</p>
          )}
          {piece.reviewedBy && (
            <div className="mt-5 flex items-start gap-2.5 border-l-2 border-emerald-500 bg-emerald-50/60 px-4 py-2.5 text-sm text-gray-700">
              <ShieldCheck className="h-4 w-4 text-emerald-600 mt-0.5 flex-shrink-0" />
              <span>
                <span className="font-semibold text-gray-900">Medically reviewed</span> by{" "}
                {piece.reviewedBy}
                {piece.reviewerTitle && `, ${piece.reviewerTitle}`}
                {piece.reviewedDate &&
                  ` · ${new Date(piece.reviewedDate).toLocaleDateString("en-US", {
                    month: "long",
                    year: "numeric",
                  })}`}
              </span>
            </div>
          )}
        </header>

        <div
          className="mdx-content"
          dangerouslySetInnerHTML={{ __html: htmlContent }}
        />

        <footer className="mt-16 pt-8 border-t border-gray-200">
          <div className="bg-[#faf6f0] rounded-none p-6 border border-[#d4c5b0]">
            <h3 className="font-serif text-xl text-gray-900 mb-2">
              Still no diagnosis?
            </h3>
            <p className="text-gray-700 mb-4">
              Describe what has been happening in a sentence or two. Five AI specialists review your case, ask what
              they need to know, and rank the rare and complex conditions that fit. SecondLook does not diagnose.
            </p>
            <Link
              href="/start"
              className="inline-flex items-center bg-[#8b2500] hover:bg-[#6d1d00] text-white px-6 py-3 rounded-none font-semibold hover:shadow-md transition-all duration-200"
            >
              Start my case
            </Link>
          </div>
        </footer>

        {/* Related Resources */}
        {related.length > 0 && (
          <section className="mt-12">
            <h2 className="text-2xl font-bold text-gray-900 mb-6">Related Resources</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {related.map((post) => (
                <Link
                  key={post.slug}
                  href={`/blog/${post.slug}`}
                  className="group bg-white rounded-none border border-gray-100 p-5 hover:shadow-xl transition-all duration-300 flex flex-col"
                >
                  <span
                    className={`self-start inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium mb-3 ${
                      post.type === "blog"
                        ? "bg-blue-100 text-blue-700"
                        : post.type === "faq"
                          ? "bg-emerald-100 text-emerald-700"
                          : post.type === "landing-page"
                            ? "bg-amber-100 text-amber-700"
                            : "bg-[#faf6f0] text-[#8b2500]"
                    }`}
                  >
                    {post.type === "blog" ? "Article" : post.type === "faq" ? "FAQ" : post.type === "landing-page" ? "Guide" : "Comparison"}
                  </span>
                  <h3 className="text-base font-bold text-gray-900 mb-2 group-hover:text-[#8b2500] transition-colors leading-snug">
                    {post.title}
                  </h3>
                  <p className="text-sm text-gray-600 leading-relaxed flex-1 line-clamp-3">{post.description}</p>
                  <div className="mt-3 flex items-center text-[#8b2500] font-medium text-sm">
                    <span>Read more</span>
                    <ArrowRight className="h-4 w-4 ml-1 group-hover:translate-x-1 transition-transform" />
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </article>
    </div>
  )
}
