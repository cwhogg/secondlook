"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Sparkles, ArrowRight, Loader2, CheckCircle } from "lucide-react"
import { findIntegrativeId, runIntegrative } from "@/lib/results/integrative-client"

interface Props {
  clinicalRequestId: string
  /**
   * True when the user opted into the integrative panel earlier (the review-
   * step order bump). When set, the panel auto-runs in the background once
   * the clinical results are on screen — the clinical differential stays the
   * primary answer; the integrative report surfaces here when ready.
   */
  optedIn?: boolean
  /**
   * "card" is the full explanation (foot of the results page). "strip" is a
   * one-row version for the top of the results, next-steps and report pages,
   * so the integrative perspective is seen without scrolling past the list.
   */
  variant?: "card" | "strip"
}

type RunState = "checking" | "idle" | "running" | "ready" | "error"

export function IntegrativeCTACard({ clinicalRequestId, optedIn = false, variant = "card" }: Props) {
  const router = useRouter()
  const [state, setState] = useState<RunState>("checking")
  const [integrativeId, setIntegrativeId] = useState("")

  // Show an existing report first; otherwise auto-run for opted-in users. The
  // server returns the saved report or refuses a second concurrent run, so
  // several copies of this component (and a page reload) never pay twice.
  useEffect(() => {
    if (!clinicalRequestId) return
    // No "already started" guard here: React may run this effect twice in
    // development, and the server makes a repeated start harmless.
    let cancelled = false
    ;(async () => {
      const existing = await findIntegrativeId(clinicalRequestId)
      if (cancelled) return
      if (existing) {
        setIntegrativeId(existing)
        return setState("ready")
      }
      if (!optedIn) return setState("idle")
      setState("running")
      try {
        const id = await runIntegrative(clinicalRequestId, () => cancelled)
        if (cancelled) return
        if (id) {
          setIntegrativeId(id)
          setState("ready")
        } else {
          setState("error")
        }
      } catch {
        if (!cancelled) setState("error")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [optedIn, clinicalRequestId])

  if (!clinicalRequestId || state === "checking") return null

  const runManually = () => {
    router.push(`/analysis-integrative?clinicalRequestId=${encodeURIComponent(clinicalRequestId)}`)
  }
  const openReport = () => {
    router.push(`/results/integrative/${integrativeId}`)
  }

  const button =
    "inline-flex items-center gap-2 rounded-md bg-amber-800 px-5 py-2.5 text-sm font-medium text-white hover:bg-amber-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2"
  const action =
    state === "running" ? (
      <div className="inline-flex items-center gap-2 rounded-md bg-amber-100 px-5 py-2.5 text-sm font-medium text-amber-900">
        <Loader2 className="h-4 w-4 animate-spin" />
        Preparing your integrative perspective… (~60–90 seconds)
      </div>
    ) : state === "ready" ? (
      <button onClick={openReport} className={button}>
        <CheckCircle className="h-4 w-4" />
        {variant === "strip" ? "View your integrative report" : "Your integrative report is ready — view it"}
      </button>
    ) : (
      <button onClick={runManually} className={button}>
        {variant === "strip" ? "Add it, free" : "Run integrative panel"}
        <ArrowRight className="h-4 w-4" />
      </button>
    )

  if (variant === "strip") {
    return (
      <div className="print:hidden mb-6 sm:mb-8 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 px-4 py-4 sm:px-6 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <Sparkles className="h-5 w-5 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-serif text-lg text-slate-900 leading-snug">
              {state === "ready" ? "Your integrative-medicine perspective is ready" : "Also see an integrative-medicine perspective"}
            </p>
            <p className="text-sm text-slate-700">
              Five complementary practitioners review the same case: root-cause ideas, tests and approaches to discuss
              with a licensed practitioner. A complementary view, not a diagnosis.
            </p>
          </div>
        </div>
        <div className="shrink-0">{action}</div>
      </div>
    )
  }

  // Header copy shifts depending on whether they asked for this earlier.
  const heading =
    optedIn && state !== "error"
      ? "Your integrative-medicine perspective"
      : "Want an integrative-medicine perspective on your case?"

  return (
    <div className="mt-12 rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-orange-50 to-amber-50 p-6 sm:p-8">
      <div className="flex items-start gap-4">
        <div className="hidden sm:flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-800 shrink-0">
          <Sparkles className="h-6 w-6" />
        </div>
        <div className="flex-1">
          <div className="text-xs font-medium uppercase tracking-wider text-amber-800 mb-2">
            Complementary perspective
          </div>
          <h3 className="text-xl sm:text-2xl font-serif text-slate-900 mb-2">{heading}</h3>
          <p className="text-sm text-slate-700 mb-5 leading-relaxed">
            A separate panel of five practitioners — Functional Medicine, Naturopath,
            Acupuncturist (TCM), Ayurvedic, and mind-body/somatic — will review your case in
            their own frameworks and produce root-cause hypotheses, functional tests to
            consider, and interventions to explore with a licensed practitioner. This is a
            complementary view of your case, not a diagnosis.
          </p>

          {state === "error" && (
            <div className="mb-3 text-sm text-amber-900">
              We couldn&rsquo;t start the integrative panel automatically. You can run it now:
            </div>
          )}
          {action}

          <div className="mt-4 text-xs text-slate-600 leading-relaxed">
            The clinical differential above remains the primary answer. This integrative report
            is separate and should be discussed with your primary care physician before acting
            on anything.
          </div>
        </div>
      </div>
    </div>
  )
}
