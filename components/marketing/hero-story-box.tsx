"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowRight } from "lucide-react"
import { trackEvent } from "@/lib/session-tracker"
import { PRIMARY_CONCERN_MAX, STARTERS, storyAfterStarter } from "@/lib/intake/hero-story"
import { AGREEMENT_LINE, beginInterview, clearPreviousCase, loadInterview } from "@/lib/interview/client"

const button =
  "inline-flex items-center justify-center gap-2 font-sans text-[0.78rem] font-semibold uppercase tracking-[0.15em] text-white bg-[#8b2500] px-6 py-3.5 hover:bg-[#6d1d00] transition-colors disabled:bg-[#cbbfb0] disabled:cursor-not-allowed"

/**
 * The homepage's first step: a box for the visitor's story in place of a
 * button. Pressing "Start my case" records the agreement shown under the box,
 * starts the interview (app/start) with those words, and opens it. Nothing is
 * read by a model before that press.
 *
 * A visitor with an interview under way on this device is offered it back
 * instead of an empty box. What they wrote is not shown on the homepage.
 */
export function HeroStoryBox() {
  const router = useRouter()
  const [story, setStory] = useState("")
  const [usedStarter, setUsedStarter] = useState(false)
  const [underWay, setUnderWay] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  // Set when a starter has just been put in the box: once React has written
  // it, the cursor goes to its end so the visitor can carry on the sentence.
  const cursorToEnd = useRef(false)

  useLayoutEffect(() => {
    if (!cursorToEnd.current) return
    cursorToEnd.current = false
    const el = box.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [story])

  useEffect(() => {
    const saved = loadInterview()
    setUnderWay(!!saved && !saved.finished)
  }, [])

  async function start(door: "story" | "documents") {
    if (busy) return
    if (door === "story" && story.trim().length < 3) {
      setError("Please write a sentence about what has been happening.")
      box.current?.focus()
      return
    }
    setBusy(true)
    setError(null)
    try {
      await beginInterview(door === "story" ? story : "", door)
      trackEvent("step-complete", {
        step: 0,
        data: { from: "hero", door, starter: usedStarter },
        form: door === "story" ? { narrativeChars: story.trim().length } : undefined,
      })
      router.push("/start")
    } catch (err: any) {
      setError(err?.message || "We could not start your case. Please try again.")
      setBusy(false)
    }
  }

  const fillStarter = (text: string) => {
    const next = storyAfterStarter(story, text)
    if (next === story) {
      box.current?.focus()
      return
    }
    cursorToEnd.current = true
    setStory(next)
    setUsedStarter(true)
  }

  if (underWay) {
    return (
      <div className="max-w-[560px] bg-white border border-[#d4c5b0] border-t-2 border-t-[#8b2500] px-4 sm:px-5 py-4 sm:py-5">
        <p className="font-serif text-lg sm:text-xl text-[#1a1a1a] leading-snug">You have a case in progress on this device.</p>
        <p className="mt-1 font-sans text-[13px] text-[#5a5a5a]">Pick it up where you left it, or begin again.</p>
        <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
          <Link href="/start" data-primary-cta className={button} onClick={() => trackEvent("step-complete", { step: 0, data: { from: "hero", door: "resume" } })}>
            <span>Continue my case</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={() => {
              clearPreviousCase()
              setUnderWay(false)
            }}
            className="font-sans text-[13px] font-medium text-[#8b2500] underline underline-offset-4 hover:text-[#6d1d00] transition-colors text-left"
          >
            Start a new case
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-[560px]">
      <p id="hero-story-hint" className="mb-2.5 font-sans text-[15px] font-semibold leading-snug text-[#1a1a1a] sm:text-base">
        A sentence or two is enough to start.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void start("story")
        }}
        className="bg-white border border-[#d4c5b0] border-t-2 border-t-[#8b2500] focus-within:ring-2 focus-within:ring-[#8b2500]"
      >
        <label
          htmlFor="hero-story"
          className="block px-4 pt-2.5 font-sans text-[11px] font-semibold uppercase tracking-[0.07em] text-[#8b2500]"
        >
          Your symptoms and experience
        </label>
        <textarea
          id="hero-story"
          aria-describedby="hero-story-hint"
          ref={box}
          rows={4}
          maxLength={PRIMARY_CONCERN_MAX}
          value={story}
          onChange={(e) => setStory(e.target.value)}
          placeholder="I’ve been exhausted for months and my legs feel weak. I get dizzy when I stand up, and my tests keep coming back normal…"
          className="block w-full resize-none border-0 bg-transparent px-4 pt-2 pb-3 font-serif-body text-base sm:text-[17px] leading-[1.55] text-[#1a1a1a] placeholder:text-[#94897b] focus:outline-none focus:ring-0"
        />
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 px-2.5 sm:pl-4 py-2.5 border-t border-[#d4c5b0] bg-[#faf6f0]">
          <span className="font-sans text-[13px] text-[#5a5a5a] text-center sm:text-left">
            or{" "}
            <button
              type="button"
              onClick={() => void start("documents")}
              disabled={busy}
              className="font-medium text-[#8b2500] underline underline-offset-[3px] hover:text-[#6d1d00] transition-colors"
            >
              I have my documents
            </button>
          </span>
          <button type="submit" data-primary-cta className={button} disabled={busy}>
            <span>{busy ? "Starting…" : "Start my case"}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </form>

      {error && (
        <p className="mt-2 font-sans text-sm text-[#6d2010]" role="alert">
          {error}
        </p>
      )}

      <p className="mt-2.5 font-sans text-[11.5px] leading-relaxed text-[#5a5a5a]">
        {AGREEMENT_LINE.replace(" our terms and privacy policy. SecondLook does not diagnose.", "")} our{" "}
        <Link href="/legal/terms" className="text-[#8b2500] underline underline-offset-2">
          terms
        </Link>{" "}
        and{" "}
        <Link href="/legal/privacy" className="text-[#8b2500] underline underline-offset-2">
          privacy policy
        </Link>
        .
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 font-sans text-[12.5px] text-[#5a5a5a]">
        <span>Not sure where to begin?</span>
        {STARTERS.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => fillStarter(s.text)}
            className="bg-white border border-[#d4c5b0] px-2.5 py-1 text-[#1a1a1a] hover:border-[#8b2500] hover:text-[#8b2500] transition-colors"
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  )
}
