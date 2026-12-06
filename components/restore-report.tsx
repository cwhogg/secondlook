"use client"

import { useEffect, useState } from "react"
import type React from "react"
import { restoreLastRun } from "@/lib/results/last-run"
import { UnsavedBanner } from "@/components/account/unsaved-banner"

/**
 * Wraps every results page. A report opened in a new tab (or after the
 * browser was closed) has nothing in sessionStorage; this fetches the
 * visitor's saved run first, so the page below renders it as usual.
 */
export function RestoreReport({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true
    restoreLastRun().finally(() => {
      if (alive) setReady(true)
    })
    return () => {
      alive = false
    }
  }, [])

  if (!ready) {
    return (
      <div className="min-h-screen bg-[#f5f0eb] flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#8b2500] mx-auto" />
          <p className="mt-4 text-gray-600">Loading your report…</p>
        </div>
      </div>
    )
  }
  return (
    <>
      <UnsavedBanner />
      {children}
    </>
  )
}
