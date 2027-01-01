"use client"

import { useEffect, useState } from "react"

type Useful = "yes" | "somewhat" | "no"
const RATING: Record<Useful, number> = { yes: 5, somewhat: 3, no: 1 }
const FOLLOW_UP: Record<Useful, string> = {
  yes: "What was most useful?",
  somewhat: "What would have made it more useful?",
  no: "What was missing or wrong?",
}

/**
 * One question on the first results screen: "Was this useful?". It sits in
 * the page and never pops up. A tap is saved at once; a box for more appears
 * only after the tap, and sending it adds to the same feedback record.
 *
 * Replaces the survey that opened by itself on the final report page (owner's
 * decision, 2026-12-31). That survey is still used for test patients.
 */
export function UsefulQuestion({ requestId }: { requestId: string }) {
  const key = `usefulAnswered:${requestId}`
  const [hidden, setHidden] = useState(true)
  const [answer, setAnswer] = useState<Useful | null>(null)
  const [feedbackId, setFeedbackId] = useState<string | null>(null)
  const [comment, setComment] = useState("")
  const [sent, setSent] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    try {
      // A test patient gets the test survey instead.
      if (sessionStorage.getItem("testUserGroundTruth")) return
      const saved = sessionStorage.getItem(key) as Useful | "done" | null
      if (saved === "done") setSent(true)
      else if (saved) setAnswer(saved)
    } catch {
      /* storage unavailable: just ask */
    }
    setHidden(false)
  }, [key])

  async function post(useful: Useful, comments?: string, id?: string | null): Promise<string | null> {
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payload: { mode: "real", useful, usefulnessRating: RATING[useful], source: "results", ...(comments ? { comments } : {}) },
          analysisRequestId: requestId || null,
          ...(id ? { feedbackId: id } : {}),
        }),
      })
      if (!res.ok) return null
      return (await res.json())?.id ?? null
    } catch {
      return null
    }
  }

  async function choose(useful: Useful) {
    setAnswer(useful)
    setFailed(false)
    try {
      sessionStorage.setItem(key, useful)
    } catch {
      /* ignore */
    }
    const id = await post(useful, undefined, feedbackId)
    if (id) setFeedbackId(id)
    else setFailed(true)
  }

  async function sendComment() {
    if (!answer) return
    const text = comment.trim()
    if (text) {
      const id = await post(answer, text, feedbackId)
      if (!id) return setFailed(true)
    }
    setSent(true)
    try {
      sessionStorage.setItem(key, "done")
    } catch {
      /* ignore */
    }
  }

  if (hidden) return null
  if (sent) {
    return (
      <div className="mt-6 border border-[#d4c5b0] bg-white px-5 py-4 text-sm text-gray-700" role="status">
        Thank you. That helps us improve SecondLook.
      </div>
    )
  }

  return (
    <div className="mt-6 border border-[#d4c5b0] bg-white px-5 py-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
        <p className="font-serif text-lg text-gray-900" id="useful-q">
          Was this useful?
        </p>
        <div className="flex gap-2" role="group" aria-labelledby="useful-q">
          {(["yes", "somewhat", "no"] as Useful[]).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => choose(u)}
              aria-pressed={answer === u}
              className={`px-4 py-2 text-sm font-medium border transition-colors ${
                answer === u ? "bg-[#8b2500] border-[#8b2500] text-white" : "bg-white border-[#d4c5b0] text-gray-800 hover:border-[#8b2500] hover:text-[#8b2500]"
              }`}
            >
              {u === "yes" ? "Yes" : u === "somewhat" ? "Somewhat" : "No"}
            </button>
          ))}
        </div>
      </div>
      {answer && (
        <div className="mt-4">
          <label htmlFor="useful-more" className="block text-sm text-gray-700 mb-1.5">
            {FOLLOW_UP[answer]} <span className="text-gray-500">(optional)</span>
          </label>
          <textarea
            id="useful-more"
            rows={2}
            maxLength={5000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className="w-full px-3 py-2 border border-[#d4c5b0] rounded-none text-sm focus:ring-2 focus:ring-[#8b2500] focus:border-transparent"
          />
          <div className="mt-2 flex items-center gap-4">
            <button type="button" onClick={sendComment} className="px-4 py-2 bg-[#8b2500] text-white text-sm font-semibold hover:bg-[#6d1d00] transition-colors">
              {comment.trim() ? "Send" : "Done"}
            </button>
            {failed && <span className="text-sm text-red-700">That did not send. Please try again.</span>}
          </div>
        </div>
      )}
    </div>
  )
}
