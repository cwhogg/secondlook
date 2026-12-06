"use client"

import { useEffect, useState } from "react"
import { IntegrativeCTACard } from "@/components/integrative-cta-card"

/**
 * The one-row integrative offer for pages that do not already track the
 * run id themselves (next steps, the report). Reads the id of the report
 * on screen and whether the visitor asked for the integrative panel.
 */
export function IntegrativeStrip() {
  const [run, setRun] = useState<{ id: string; optedIn: boolean } | null>(null)
  useEffect(() => {
    try {
      const id = sessionStorage.getItem("clinicalRequestId")
      if (id) setRun({ id, optedIn: localStorage.getItem("integrativeOptIn") === "true" })
    } catch {
      /* storage unavailable */
    }
  }, [])
  if (!run) return null
  return <IntegrativeCTACard clinicalRequestId={run.id} optedIn={run.optedIn} variant="strip" />
}
