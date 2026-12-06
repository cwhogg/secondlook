"use client"

import { useEffect, useState } from "react"
import { CheckCircle2 } from "lucide-react"
import { SaveCard, WhySave } from "@/components/account/save-card"
import { currentRunId, getMe, saveCurrentRun } from "@/lib/accounts/client"

/**
 * Top of every results page. For a visitor without a login it says the
 * report is not saved and offers to save it. For a signed-in visitor it
 * makes sure the report on screen is in their account.
 */
export function UnsavedBanner() {
  const [state, setState] = useState<"hidden" | "unsaved" | "form" | "saved">("hidden")

  useEffect(() => {
    let alive = true
    const runId = currentRunId()
    if (!runId || !sessionStorage.getItem("analysisResults")) return
    getMe().then(async (me) => {
      if (!alive) return
      if (!me.signedIn) return setState("unsaved")
      if (!me.account?.runs.some((r) => r.id === runId)) await saveCurrentRun()
    })
    return () => {
      alive = false
    }
  }, [])

  if (state === "hidden") return null
  if (state === "saved") {
    return (
      <div className="print:hidden bg-[#eef7f1] border-b border-[#b9dcc6] px-4 py-2.5 text-center text-sm text-[#14532d]">
        <CheckCircle2 className="inline h-4 w-4 mr-1.5 -mt-0.5" aria-hidden="true" />
        Saved. You can open this report again from <a href="/account" className="underline font-semibold">My reports</a>, and{" "}
        <a href="/assistant" className="underline font-semibold">ask questions about it</a>.
      </div>
    )
  }
  if (state === "form") {
    return (
      <div className="print:hidden bg-[#faf6f0] border-b border-[#d4c5b0] px-4 py-5">
        <div className="max-w-lg mx-auto">
          <SaveCard source="results" heading="Save this report" intro={<WhySave />} onDone={() => setState("saved")} />
          <p className="mt-3 text-center">
            <button onClick={() => setState("unsaved")} className="text-sm text-gray-600 underline">
              Not now
            </button>
          </p>
        </div>
      </div>
    )
  }
  return (
    <div className="print:hidden bg-[#faf6f0] border-b border-[#d4c5b0] px-4 py-2.5 text-center text-sm text-gray-800">
      This report is not saved. It stays in this browser only.{" "}
      <button onClick={() => setState("form")} className="font-semibold text-[#8b2500] underline">
        Create a login to keep it
      </button>
    </div>
  )
}
