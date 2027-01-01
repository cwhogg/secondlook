"use client"

/**
 * The pieces of the interview screens (app/start). Presentation only: the
 * page holds the state and decides what comes next.
 *
 * Copy rules (owner, 2026-12-31): always "AI specialists" and "your AI
 * neurologist"; plain, professional words; every state shown is a real one.
 */
import type React from "react"
import { useState } from "react"
import Link from "next/link"
import { ArrowLeft, ArrowRight, Check } from "lucide-react"
import { aiSpecialistName } from "@/lib/interview/labels"
import { RED_FLAG_ADVICE, RED_FLAG_FOOTNOTE } from "@/lib/interview/red-flags"
import type { InterviewQuestion, PanelMember, Possibility, RedFlagCategory } from "@/lib/interview/types"

export const btn =
  "inline-flex w-full items-center justify-center gap-2 bg-[#8b2500] px-5 py-3.5 font-sans text-[0.78rem] font-semibold uppercase tracking-[0.13em] text-white transition-colors hover:bg-[#6d1d00] disabled:cursor-not-allowed disabled:bg-[#cbbfb0]"
export const btnGhost =
  "inline-flex w-full items-center justify-center gap-2 border border-[#8b2500] px-5 py-3.5 font-sans text-[0.78rem] font-semibold uppercase tracking-[0.13em] text-[#8b2500] transition-colors hover:bg-[#faf1ea]"
const chip =
  "border border-[#d4c5b0] bg-white px-4 py-2.5 font-sans text-[15px] text-[#1a1a1a] transition-colors hover:border-[#8b2500] hover:text-[#8b2500] aria-pressed:border-[#8b2500] aria-pressed:bg-[#8b2500] aria-pressed:text-white"
const field =
  "block w-full resize-none rounded-none border border-[#d4c5b0] bg-white px-3 py-2.5 font-serif-body text-base leading-relaxed text-[#1a1a1a] placeholder:text-[#94897b] focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[#8b2500]"

/** The page frame: wordmark and where the visitor is, the screen, and the two standing actions. */
export function InterviewShell({
  progress,
  onBack,
  footer,
  children,
}: {
  progress: string
  onBack?: () => void
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-screen flex-col bg-[#f5f0eb]">
      <header className="border-b border-[#d4c5b0]">
        <div className="mx-auto flex max-w-[600px] items-baseline justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/" className="font-serif text-[1.25rem] font-semibold">
            <span className="text-[#1a1a1a]">Second</span>
            <span className="text-[#8b2500]">Look</span>
          </Link>
          <span className="text-right font-sans text-[0.8rem] text-[#5a5a5a]" aria-live="polite">
            {progress}
          </span>
        </div>
      </header>
      <main id="main-content" className="mx-auto flex w-full max-w-[600px] flex-1 flex-col gap-4 px-4 py-5 sm:px-6 sm:py-7">
        {onBack && (
          <button type="button" onClick={onBack} className="-mb-1 inline-flex items-center gap-1.5 self-start font-sans text-[0.8rem] text-[#5a5a5a] hover:text-[#8b2500]">
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
        )}
        {children}
      </main>
      {footer && (
        <footer className="sticky bottom-0 border-t border-[#d4c5b0] bg-[#faf6f0]">
          <div className="mx-auto flex max-w-[600px] items-center justify-between gap-3 px-4 py-3 sm:px-6">{footer}</div>
        </footer>
      )}
    </div>
  )
}

export function FooterButton({ primary, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button
      type="button"
      data-primary-cta
      {...rest}
      className={`border px-3 py-2 font-sans text-[0.8rem] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        primary ? "border-[#8b2500] bg-white font-semibold text-[#8b2500] hover:bg-[#faf1ea]" : "border-[#d4c5b0] bg-white text-[#1a1a1a] hover:border-[#8b2500]"
      }`}
    >
      {children}
    </button>
  )
}

/**
 * The small heading at the top of a card, with an optional note on the right
 * (a count or a status). The note never wraps and never squeezes the heading;
 * a heading too long for one line breaks into even lines.
 */
export function CardLabel({ as: Tag = "p", children, aside }: { as?: "p" | "h2"; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-3">
      <Tag className="min-w-0 font-sans text-[11px] font-semibold uppercase leading-[1.45] tracking-[0.07em] text-[#8b2500] [text-wrap:balance]">{children}</Tag>
      {aside && <span className="shrink-0 whitespace-nowrap font-sans text-xs leading-[1.45] text-[#5a5a5a]">{aside}</span>}
    </div>
  )
}

/** The panel as it forms: names appear as the specialists are chosen. */
export function PanelStrip({ panel, reviewing }: { panel: PanelMember[]; reviewing: boolean }) {
  const chosen = panel.length === 5
  return (
    <section className="border border-[#d4c5b0] bg-white px-4 py-3.5" aria-live="polite">
      <CardLabel as="h2" aside={!chosen ? "Choosing 5 of 15" : reviewing ? "Reviewing your case" : "5 of 15 specialties"}>
        Your AI specialists
      </CardLabel>
      <ul className="flex flex-wrap gap-1.5">
        {chosen
          ? panel.map((p) => (
              <li key={p.type} className="rounded-full border border-[#8b2500] bg-white px-2.5 py-0.5 font-sans text-xs text-[#8b2500]">
                {p.label}
              </li>
            ))
          : [0, 1, 2, 3, 4].map((i) => (
              <li key={i} className="h-[22px] w-24 animate-pulse rounded-full border border-dashed border-[#d4c5b0] bg-[#faf6f0] motion-reduce:animate-none" />
            ))}
      </ul>
      <p className="mt-2.5 font-sans text-[13px] leading-snug text-[#5a5a5a]">
        {chosen
          ? "All five are going through what you have told us so far. Each works separately."
          : "We pick the five AI specialists that best fit what you wrote, from 15 specialties. A geneticist and a general internist look at every case."}
      </p>
    </section>
  )
}

/** The answer a question card hands back. */
export interface GivenAnswer {
  value: "yes" | "no" | "unsure" | "choice" | "text"
  choice?: string
  text?: string
}

/** One question: who asked it, the question, one-tap answers, room to say more, and why it is asked. */
export function QuestionCard({
  label,
  count,
  question,
  previous,
  onAnswer,
}: {
  /** "From your AI neurologist", or the opening-question label. */
  label: string
  /** "2 of 4", shown on the right of the label. */
  count?: string
  question: Pick<InterviewQuestion, "text" | "why" | "kind" | "options">
  previous?: GivenAnswer
  onAnswer: (a: GivenAnswer) => void
}) {
  const [text, setText] = useState(previous?.text ?? "")
  const extra = text.trim() || undefined
  return (
    <section className="border border-[#d4c5b0] border-t-2 border-t-[#8b2500] bg-white px-4 py-4 sm:px-5">
      <CardLabel aside={count}>{label}</CardLabel>
      <h1 className="mb-4 font-serif-body text-[1.2rem] leading-snug text-[#1a1a1a] sm:text-[1.3rem]">{question.text}</h1>

      {question.kind === "yes_no" && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Your answer">
          {(["yes", "no", "unsure"] as const).map((v) => (
            <button key={v} type="button" data-primary-cta className={chip} aria-pressed={previous?.value === v} onClick={() => onAnswer({ value: v, text: extra })}>
              {v === "yes" ? "Yes" : v === "no" ? "No" : "Not sure"}
            </button>
          ))}
        </div>
      )}
      {question.kind === "choice" && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Your answer">
          {(question.options ?? []).map((o) => (
            <button key={o} type="button" data-primary-cta className={chip} aria-pressed={previous?.choice === o} onClick={() => onAnswer({ value: "choice", choice: o, text: extra })}>
              {o}
            </button>
          ))}
          {!(question.options ?? []).some((o) => /^(not sure|i('| a)?m not sure|don.?t know)/i.test(o.trim())) && (
            <button type="button" className={chip} aria-pressed={previous?.value === "unsure"} onClick={() => onAnswer({ value: "unsure", text: extra })}>
              Not sure
            </button>
          )}
        </div>
      )}

      <label className="mt-3 block">
        <span className="sr-only">{question.kind === "open" ? "Your answer" : "Add anything else"}</span>
        <textarea
          rows={question.kind === "open" ? 3 : 2}
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={question.kind === "open" ? "Write your answer here" : "Add anything else (optional)"}
          className={`${field} ${question.kind === "open" ? "" : "bg-[#faf6f0] text-[15px]"}`}
        />
      </label>
      {question.kind === "open" && (
        <div className="mt-3 flex gap-2">
          <button type="button" data-primary-cta className={btn} disabled={!extra} onClick={() => onAnswer({ value: "text", text: extra })}>
            Continue <ArrowRight className="h-4 w-4" />
          </button>
          <button type="button" className={`${chip} whitespace-nowrap`} onClick={() => onAnswer({ value: "unsure" })}>
            Not sure
          </button>
        </div>
      )}

      {question.why && (
        <p className="mt-4 border-t border-[#eee6da] pt-3 font-sans text-[13px] leading-relaxed text-[#5a5a5a]">
          <span className="font-semibold text-[#1a1a1a]">Why we’re asking.</span> {question.why}
        </p>
      )}
    </section>
  )
}

export function RoundDots({ total, index }: { total: number; index: number }) {
  return (
    <div className="flex gap-1.5" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-1 flex-1 ${i < index ? "bg-[#8b2500]" : i === index ? "bg-[#c9a96e]" : "bg-[#e2d8ca]"}`} />
      ))}
    </div>
  )
}

export interface SpecialistState {
  state: "working" | "done" | "failed"
  questionCount?: number
  enough?: boolean
  leading?: Possibility[]
}

/** A ring that fills as specialists finish. It shows a count of real events, not a clock. */
function ProgressRing({ done, total }: { done: number; total: number }) {
  const c = 2 * Math.PI * 27
  const complete = done >= total
  return (
    <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" className="flex-shrink-0">
      <circle cx="32" cy="32" r="27" fill="none" stroke="#eee6da" strokeWidth="6" />
      <circle cx="32" cy="32" r="27" fill="none" stroke="#8b2500" strokeWidth="6" strokeDasharray={c} strokeDashoffset={c * (1 - done / total)} transform="rotate(-90 32 32)" className="transition-[stroke-dashoffset] duration-500 motion-reduce:transition-none" />
      <text x="32" y="37" textAnchor="middle" fontSize="15" fontWeight="600" fill="#1a1a1a" fontFamily="var(--font-instrument), sans-serif">
        {complete ? "✓" : `${done}/${total}`}
      </text>
    </svg>
  )
}

/**
 * The wait for a round. Every row is a specialist's real state: working
 * until its reply arrives, then done, with what it is considering so far
 * when that is switched on. Nothing here is timed or animated to look busy.
 */
export function RoundWait({ panel, states, first }: { panel: PanelMember[]; states: Record<string, SpecialistState>; first: boolean }) {
  const done = panel.filter((p) => states[p.type] && states[p.type].state !== "working").length
  const anyLeading = panel.some((p) => states[p.type]?.leading?.length)
  return (
    <>
      <section className="flex items-center gap-4" aria-live="polite">
        <ProgressRing done={done} total={Math.max(1, panel.length)} />
        <div>
          <h1 className="font-serif-body text-[1.15rem] font-semibold leading-snug text-[#1a1a1a]">
            {first ? "Your AI specialists are finishing their first review" : "Your AI specialists are going through your answers"}
          </h1>
          <p className="font-sans text-[13px] text-[#5a5a5a]">
            {done} of {panel.length} ready. This usually takes about ten seconds.
          </p>
        </div>
      </section>
      <ul className="border border-[#d4c5b0] bg-white">
        {panel.map((p) => {
          const s = states[p.type]
          const finished = s && s.state === "done"
          return (
            <li key={p.type} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-t border-[#eee6da] px-4 py-2.5 first:border-t-0">
              <span className="font-serif-body text-[15px] font-semibold text-[#1a1a1a]">{p.label}</span>
              <span className={`text-right font-sans text-xs font-semibold ${finished ? "text-[#3d6b4f]" : "text-[#8b2500]"}`}>
                {!s || s.state === "working" ? (first ? "Reviewing your case" : "Going through your answers") : s.state === "failed" ? "Could not finish" : (
                  <span className="inline-flex items-center gap-1">
                    <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    {s.enough || !s.questionCount ? "Has what it needs" : `${s.questionCount} question${s.questionCount > 1 ? "s" : ""}`}
                  </span>
                )}
              </span>
              <span className={`col-span-2 font-sans text-[13px] ${finished && s?.leading?.length ? "text-[#1a1a1a]" : "text-[#5a5a5a]"}`}>
                {finished && s?.leading?.length ? `Considering: ${s.leading.map((l) => l.name).join(" · ")}` : p.every ? `Looks at every case. ${p.brief}.` : `${p.brief}.`}
              </span>
            </li>
          )
        })}
      </ul>
      {anyLeading && <p className="font-sans text-[13px] italic text-[#5a5a5a]">These are early ideas, not a diagnosis. They will change as you tell us more.</p>}
      <p className="border-l-2 border-[#c9a96e] pl-3 font-sans text-[13px] leading-relaxed text-[#5a5a5a]">
        <span className="font-semibold text-[#1a1a1a]">What’s happening.</span>{" "}
        {first
          ? "Five AI specialists are each going through what you wrote. They work separately, so one cannot sway another. Each is writing the questions it most needs you to answer."
          : "Each AI specialist is going through your answers on its own. Each one suggests new questions. We keep the ones that will narrow things down the most."}
      </p>
    </>
  )
}

/** Fixed urgent-care advice, shown at once when an answer calls for it. */
export function UrgentCard({ category, onContinue }: { category: RedFlagCategory; onContinue: () => void }) {
  const advice = RED_FLAG_ADVICE[category]
  return (
    <>
      <section className="border border-[#d9a08e] bg-[#fdf1ed] px-4 py-4 text-[#6d2010] sm:px-5" role="alert">
        <h1 className="mb-2 font-serif-body text-[1.2rem] font-semibold">{advice.title}</h1>
        <p className="mb-3 font-sans text-[15px] leading-relaxed">{advice.body}</p>
        <p className="mb-4 font-sans text-[15px] leading-relaxed">{RED_FLAG_FOOTNOTE}</p>
        <button type="button" data-primary-cta className={btn} onClick={onContinue}>
          I understand. Continue
        </button>
      </section>
      <p className="font-sans text-xs text-[#5a5a5a]">You are seeing this because of what you just told us. It is a standard safety message, not part of your result.</p>
    </>
  )
}

export function specialistByline(by: string): string {
  return `From your ${aiSpecialistName(by)}`
}
