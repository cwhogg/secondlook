"use client"

import Link from "next/link"
import { ArrowRight, Home } from "lucide-react"

/**
 * The step after the report (owner, 2027-01-01): the person's Home page,
 * with the report, their record and their conversations. Shown on the
 * results pages. Home asks someone without a login to create one.
 */
export function HomeCard({ className = "" }: { className?: string }) {
  return (
    <section aria-label="Your Home page" className={`print:hidden border border-[#d4c5b0] border-l-4 border-l-[#8b2500] bg-white px-4 py-4 sm:px-6 sm:py-5 ${className}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <Home className="mt-0.5 h-5 w-5 shrink-0 text-[#8b2500]" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-serif text-lg leading-snug text-gray-900">Next: your Home page</p>
            <p className="text-sm text-gray-700">
              Your report, your record of symptoms and findings, and your conversations with your AI specialists, kept in one place. Your AI specialists can also ask you more questions there.
            </p>
          </div>
        </div>
        <Link href="/home" data-home-link className="inline-flex shrink-0 items-center justify-center gap-2 bg-[#8b2500] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#6d1d00]">
          Go to your Home page <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  )
}

/** The same step as a small link, for the top of a results page. */
export function HomeLink({ className = "" }: { className?: string }) {
  return (
    <Link href="/home" data-home-link className={`print:hidden inline-flex items-center gap-1.5 text-sm font-semibold ${className}`}>
      <Home className="h-4 w-4" aria-hidden="true" />
      Your Home
    </Link>
  )
}
