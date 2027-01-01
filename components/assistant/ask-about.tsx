"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { MessageCircleQuestion } from "lucide-react"

function useRunId(): string | null {
  const [id, setId] = useState<string | null>(null)
  useEffect(() => {
    try {
      setId(sessionStorage.getItem("clinicalRequestId"))
    } catch {
      /* storage unavailable */
    }
  }, [])
  return id
}

const href = (runId: string, about?: string) =>
  `/assistant?run=${encodeURIComponent(runId)}${about ? `&about=${encodeURIComponent(about.slice(0, 280))}` : ""}`

/** Small link beside one item of the report: opens the assistant with that item attached. */
export function AskAbout({ about, className = "" }: { about: string; className?: string }) {
  const runId = useRunId()
  if (!runId) return null
  return (
    <Link
      href={href(runId, about)}
      className={`print:hidden inline-flex items-center gap-1.5 text-sm font-semibold text-[#8b2500] hover:text-[#6d1d00] underline underline-offset-2 ${className}`}
    >
      <MessageCircleQuestion className="h-4 w-4" aria-hidden="true" />
      Ask about this
    </Link>
  )
}

/** One-row invitation at the top of a results page. */
export function AssistantStrip() {
  const runId = useRunId()
  if (!runId) return null
  return (
    <div className="print:hidden mb-6 sm:mb-8 border border-[#d4c5b0] bg-white px-4 py-4 sm:px-6 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <MessageCircleQuestion className="h-5 w-5 text-[#8b2500] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-serif text-lg text-gray-900 leading-snug">Ask your AI specialists</p>
          <p className="text-sm text-gray-700">
            The SecondLook assistant has everything your AI specialists found. It answers from your report and from
            named sources it looks up, and says so when something is not established.
          </p>
        </div>
      </div>
      <Link
        href={href(runId)}
        className="shrink-0 inline-flex items-center justify-center gap-2 bg-[#8b2500] hover:bg-[#6d1d00] text-white font-semibold px-5 py-2.5 text-sm"
      >
        Ask a question
      </Link>
    </div>
  )
}
