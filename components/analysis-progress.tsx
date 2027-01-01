"use client"

/**
 * The analysis waiting screen. It shows the analysis happening, in plain
 * words, from the progress the analysis itself reports: each AI specialist
 * finishing and what it is considering, each possible diagnosis being
 * checked, the ranking being double-checked by a separate AI, the report
 * being written.
 *
 * Rules (owner, 2026-12-31): only real states; possibilities are shown while
 * the work is in progress and always labelled as not a diagnosis; nothing is
 * asked of the visitor during the wait; "you can leave this page", never
 * "close"; always "AI specialists". Time left is in whole minutes
 * (lib/results/stage-timing.ts).
 *
 * Owner, 2027-01-01: no percentages here. Each AI specialist's own figure
 * depends on the case and is often low, which reads as a weak result; the
 * report carries the numbers. Possibilities are shown by name and order only.
 * The step in progress always shows that it is working and for how long, and
 * a finished step folds down to one line so the current one stays in view.
 */
import type React from "react"
import { useEffect, useRef, useState } from "react"
import { Check } from "lucide-react"
import type { PipelineProgress } from "@/lib/types/pipeline"
import { panelMember, specialistLabel } from "@/lib/interview/labels"
import { percentDone, timeLeftLabel, type Milestone } from "@/lib/results/stage-timing"
import { InterviewShell } from "@/components/interview/parts"

interface Scored {
  name: string
  score: number
}

const specialtyOf = (raw: unknown) => String(raw || "").replace(/^specialist-v\d+-/, "").replace(/-agent$/, "")

/** Where the analysis has got to, from the progress it has reported so far. */
export function milestoneOf(events: PipelineProgress[]): Milestone {
  let m: Milestone = "start"
  for (const e of events) {
    const data = (e as any).data
    switch (e.stage as string) {
      case "extraction-complete": m = "triage"; break
      case "triage":
      case "specialist-selection":
      case "specialists": m = "specialists"; break
      case "specialists-complete": m = "combining"; break
      case "evidence": m = "checking"; break
      case "evidence-complete": m = "ranking"; break
      case "synthesis": {
        // Three messages share this stage name: ranking begins, the double-check begins, its findings are applied.
        const sofar = m as Milestone
        m = data?.phase === "critique" ? "double-check" : e.percentage >= 84 ? "applying" : sofar === "double-check" || sofar === "applying" ? sofar : "ranking"
        break
      }
      case "synthesis-complete": m = "wording"; break
      case "report": m = "report"; break
      case "complete": m = "done"; break
    }
  }
  return m
}

const ORDER: Milestone[] = ["start", "triage", "specialists", "combining", "checking", "ranking", "double-check", "applying", "wording", "report", "done"]
const reached = (now: Milestone, m: Milestone) => ORDER.indexOf(now) >= ORDER.indexOf(m)

function Possibilities({ items, strong }: { items: Scored[]; strong?: boolean }) {
  return (
    <ol className="mt-2 border border-[#d4c5b0] bg-white">
      {items.map((p, i) => (
        <li key={`${p.name}-${i}`} className="grid grid-cols-[18px_1fr_auto] items-baseline gap-2 border-t border-[#eee6da] px-3 py-1.5 first:border-t-0">
          <span className="font-sans text-xs font-semibold text-[#8b2500]">{i + 1}</span>
          <span className={`col-span-2 font-serif-body text-[14px] text-[#1a1a1a] ${strong && i === 0 ? "font-semibold" : ""}`}>{p.name}</span>
        </li>
      ))}
    </ol>
  )
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`

/** Under the step in progress: a moving bar, how long it has run, and how long it usually takes. */
function Working({ seconds, usual }: { seconds: number; usual: string }) {
  return (
    <div className="mt-1.5" data-working>
      <div className="h-[3px] overflow-hidden bg-[#e2d8ca]" aria-hidden="true">
        <div className="h-full w-1/3 bg-[#8b2500] animate-[sl-working_1.5s_ease-in-out_infinite] motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40" />
      </div>
      <p className="mt-1 font-sans text-xs text-[#5a5a5a]">
        Working · <span className="tabular-nums">{clock(seconds)}</span> so far · usually takes {usual}
      </p>
    </div>
  )
}

function Stage({ state, title, sub, children }: { state: "done" | "now" | "todo"; title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className={`relative pb-3.5 pl-7 ${state === "todo" ? "text-[#8a8074]" : "text-[#1a1a1a]"}`}>
      <span
        className={`absolute left-0.5 top-[5px] grid h-[14px] w-[14px] place-items-center rounded-full border ${
          state === "done" ? "border-[#3d6b4f] bg-[#3d6b4f]" : state === "now" ? "border-[#8b2500] bg-[#8b2500] ring-[3px] ring-[rgba(139,37,0,0.18)]" : "border-[#c9b9a3] bg-[#f5f0eb]"
        }`}
        aria-hidden="true"
      >
        {state === "done" && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3.5} />}
      </span>
      <p className="font-sans text-[15px] font-semibold leading-snug">
        {title}
        <span className="sr-only">{state === "done" ? " (done)" : state === "now" ? " (in progress)" : " (to come)"}</span>
      </p>
      {sub && <p className="font-sans text-[13px] leading-snug text-[#5a5a5a]">{sub}</p>}
      {children}
    </li>
  )
}

export function AnalysisProgress({
  events,
  lookups = {},
  aside,
  interviewPanel,
}: {
  events: PipelineProgress[]
  /** Medical references each specialist has checked so far, by specialty. */
  lookups?: Record<string, number>
  /** Shown under the bar (for example, which account the report will be saved to). */
  aside?: React.ReactNode
  /** The specialists who asked the interview questions, to say when the panel differs. */
  interviewPanel?: string[]
}) {
  const milestone = milestoneOf(events)
  const [seconds, setSeconds] = useState(0)
  const since = useRef(Date.now())
  useEffect(() => {
    since.current = Date.now()
    setSeconds(0)
    const t = setInterval(() => setSeconds(Math.round((Date.now() - since.current) / 1000)), 1000)
    return () => clearInterval(t)
  }, [milestone])

  const data = (stage: string) => (events.find((e) => (e.stage as string) === stage) as any)?.data
  // A page reloaded mid-run has only a stand-in heartbeat: the live view is gone but the run goes on.
  const resumed = events.length > 0 && events.every((e) => (e.stage as string) === "heartbeat")
  const symptomCount: number | undefined = data("extraction-complete")?.symptomCount
  const panel: string[] = (data("specialist-selection")?.selectedSpecialties ?? data("specialists")?.specialties ?? []).map(specialtyOf)
  const finished = new Map<string, Scored[]>()
  const failed = new Set<string>()
  for (const e of events) {
    const d = (e as any).data
    if ((e.stage as string) === "specialist-done") finished.set(specialtyOf(d?.specialty), (d?.top ?? []).map((h: any) => ({ name: h.diagnosis, score: h.confidenceScore || 0 })))
    if ((e.stage as string) === "specialist-failed") failed.add(specialtyOf(d?.specialty))
  }
  const totalLookups = Object.values(lookups).reduce((a, b) => a + b, 0)
  // Every possibility the AI specialists raised, by name, once each: what the checking step works through.
  const raised: string[] = []
  for (const r of (data("specialists-complete")?.results ?? []) as { hypotheses?: { diagnosis?: string }[] }[]) {
    for (const h of r.hypotheses ?? []) {
      const name = (h.diagnosis || "").trim()
      if (name && !raised.some((x) => x.toLowerCase() === name.toLowerCase())) raised.push(name)
    }
  }
  const toCheck: number | undefined = data("evidence")?.hypothesesCount
  const checked: number | undefined = data("evidence-complete")?.evaluatedCount
  const before: Scored[] = ((events.find((e) => (e as any).data?.phase === "critique") as any)?.data?.ranked ?? []).map((h: any) => ({ name: h.diagnosis, score: h.confidenceScore || 0 }))
  const after: Scored[] = (data("synthesis-complete")?.topDiagnoses ?? []).slice(0, 5).map((h: any) => ({ name: h.displayName || h.diagnosis, score: h.probabilityScore ?? h.confidenceScore ?? 0 }))
  const sameOrder = before.length > 0 && after.length > 0 && before.slice(0, 3).every((b, i) => (data("synthesis-complete")?.topDiagnoses?.[i]?.diagnosis || "").toLowerCase() === b.name.toLowerCase())

  const came = (interviewPanel ?? []).filter(Boolean)
  const joined = came.length === 5 && panel.length === 5 ? panel.filter((t) => !came.includes(t)) : []
  const left = came.length === 5 && panel.length === 5 ? came.filter((t) => !panel.includes(t)) : []

  const label = resumed ? "Still running" : timeLeftLabel(milestone, seconds)
  const at = (m: Milestone) => reached(milestone, m)
  // Each AI specialist's row is shown while they work; once all five finish the step folds to one line.
  const showSpecialistViews = milestone === "specialists"

  return (
    <InterviewShell
      progress={label}
      footer={<p data-primary-cta className="w-full text-center font-sans text-[13px] text-[#5a5a5a]">You can leave this page. The analysis keeps going, and your result will be here when you come back.</p>}
    >
      <div data-stage-key={`${milestone}:${finished.size}`} className="flex flex-col gap-4">
        <div className="h-1.5 bg-[#e2d8ca]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={resumed ? undefined : percentDone(milestone, seconds)} aria-label="Analysis progress">
          <div className="h-full bg-[#8b2500] transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${resumed ? 50 : percentDone(milestone, seconds)}%` }} />
        </div>
        {aside}

        {resumed ? (
          <section className="border border-[#d4c5b0] bg-white px-4 py-4">
            <h1 className="font-serif-body text-[1.15rem] font-semibold text-[#1a1a1a]">Your analysis is still running</h1>
            <p className="mt-1 font-sans text-sm leading-relaxed text-[#5a5a5a]">This page was reloaded, so the step-by-step view is gone, but the work carried on. Your result will appear here as soon as it is ready.</p>
          </section>
        ) : (
          <>
            {joined.length > 0 && (
              <section className="border border-[#e3cdb8] bg-[#faf1ea] px-4 py-3 font-sans text-[13px] leading-relaxed text-[#4a4a4a]" aria-live="polite">
                <span className="font-semibold text-[#8b2500]">Your panel of AI specialists changed.</span>{" "}
                {joined.map((t, i) => {
                  const out = left[i]
                  return (
                    <span key={t}>
                      An AI {specialistLabel(t).toLowerCase()} has joined{out ? ` in place of the AI ${specialistLabel(out).toLowerCase()}` : ""}. With your answers, your case points more toward {panelMember(t).brief.charAt(0).toLowerCase() + panelMember(t).brief.slice(1)}
                      {out ? ` than toward ${panelMember(out).brief.charAt(0).toLowerCase() + panelMember(out).brief.slice(1)}` : ""}.{" "}
                    </span>
                  )
                })}
              </section>
            )}

            <ol aria-live="polite">
              <Stage state={at("triage") ? "done" : "now"} title={at("triage") ? "We read everything you told us" : "Reading everything you told us"} sub={at("triage") && symptomCount ? `${symptomCount} symptom${symptomCount === 1 ? "" : "s"} and findings` : undefined} />

              <Stage
                state={panel.length ? "done" : at("triage") ? "now" : "todo"}
                title={panel.length ? "We picked the 5 AI specialists who fit your case" : "Pick the 5 AI specialists who fit your case"}
                sub={panel.length ? `Chosen from 15 specialties${came.length === 5 ? (joined.length ? " · one changed after your answers" : " · the same five who asked your questions") : ""}` : undefined}
              />

              <Stage
                state={at("combining") ? "done" : milestone === "specialists" && panel.length ? "now" : "todo"}
                title={at("combining") ? "All five AI specialists have finished" : "Each AI specialist is reviewing your case on its own"}
                sub={at("combining") && totalLookups > 0 ? `Between them they checked ${totalLookups} medical references` : undefined}
              >
                {panel.length > 0 && showSpecialistViews && (
                  <ul className="mt-2 border border-[#d4c5b0] bg-white">
                    {panel.map((t) => {
                      const done = finished.has(t)
                      const looks = lookups[t] || 0
                      const views = finished.get(t) ?? []
                      return (
                        <li key={t} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-t border-[#eee6da] px-3 py-2 first:border-t-0">
                          <span className="font-serif-body text-[14px] font-semibold text-[#1a1a1a]">{specialistLabel(t)}</span>
                          <span className={`text-right font-sans text-xs font-semibold ${done ? "text-[#3d6b4f]" : "text-[#8b2500]"}`}>
                            {failed.has(t) ? "Could not finish" : done ? `Done${looks ? ` · checked ${looks} reference${looks === 1 ? "" : "s"}` : ""}` : looks ? `Checking medical references · ${looks}` : "Reviewing your case"}
                          </span>
                          {done && views.length > 0
                            ? views.slice(0, 2).map((v) => (
                                <span key={v.name} className="col-span-2 font-sans text-[13px] leading-snug text-[#1a1a1a]">
                                  {v.name}
                                </span>
                              ))
                            : !done && <span className="col-span-2 font-sans text-[13px] text-[#5a5a5a]">{panelMember(t).brief}</span>}
                        </li>
                      )
                    })}
                  </ul>
                )}
                {milestone === "specialists" && panel.length > 0 && <Working seconds={seconds} usual="about two minutes" />}
              </Stage>

              <Stage
                state={at("ranking") ? "done" : at("combining") ? "now" : "todo"}
                title={`${at("ranking") ? "Checked" : at("combining") ? "Checking" : "Check"} each possible diagnosis against the criteria doctors use to confirm it`}
                sub={
                  at("ranking")
                    ? checked
                      ? `${checked} possible diagnoses checked`
                      : undefined
                    : milestone === "combining"
                      ? "First, putting the five AI specialists’ lists together"
                      : milestone === "checking"
                        ? `${toCheck ? `${toCheck} possible diagnoses` : "Every possible diagnosis"}, each held against its published criteria`
                        : undefined
                }
              >
                {(milestone === "combining" || milestone === "checking") && (
                  <>
                    <Working seconds={seconds} usual={milestone === "combining" ? "a few seconds" : "about a minute"} />
                    {raised.length > 0 && (
                      <div className="mt-2 border border-[#d4c5b0] bg-white px-3 py-2">
                        <p className="font-sans text-[11px] font-semibold uppercase tracking-[0.07em] text-[#8b2500]">Raised by your AI specialists</p>
                        <ul className="mt-1 space-y-0.5 font-sans text-[13px] leading-snug text-[#1a1a1a]">
                          {raised.slice(0, 8).map((n) => (
                            <li key={n}>{n}</li>
                          ))}
                        </ul>
                        {raised.length > 8 && <p className="mt-1 font-sans text-xs text-[#5a5a5a]">and {raised.length - 8} more</p>}
                      </div>
                    )}
                  </>
                )}
              </Stage>

              <Stage
                state={at("wording") ? "done" : at("ranking") ? "now" : "todo"}
                title={
                  at("wording")
                    ? "Possible diagnoses put in order and double-checked"
                    : milestone === "double-check"
                      ? "A separate AI is double-checking these possible diagnoses"
                      : milestone === "applying"
                        ? "Applying what the double-check found"
                        : at("ranking")
                          ? "Putting the possible diagnoses in order, most likely first"
                          : "Put the possible diagnoses in order, most likely first"
                }
                sub={
                  at("wording")
                    ? before.length
                      ? sameOrder
                        ? "The double-check agreed with the order."
                        : "The double-check changed the order."
                      : undefined
                    : milestone === "double-check"
                      ? "It challenges the reasoning behind each one, tests whether the order holds up, and looks for anything the AI specialists missed"
                      : !at("ranking")
                        ? "Then a separate AI double-checks them"
                        : undefined
                }
              >
                {!at("wording") && at("ranking") && <Working seconds={seconds} usual={milestone === "double-check" ? "about a minute" : milestone === "applying" ? "under half a minute" : "under half a minute"} />}
                {at("wording") && after.length > 0 ? <Possibilities items={after} strong /> : (milestone === "double-check" || milestone === "applying") && before.length > 0 ? <Possibilities items={before} strong /> : null}
              </Stage>

              <Stage state={milestone === "done" ? "done" : at("wording") ? "now" : "todo"} title={at("wording") ? "Writing your report" : "Write your report"} sub="What to test, who to see, and warning signs to watch for">
                {at("wording") && milestone !== "done" && <Working seconds={seconds} usual="under a minute" />}
              </Stage>
            </ol>

            {at("specialists") && finished.size > 0 && (
              <p className="font-sans text-[13px] italic text-[#5a5a5a]">
                {at("double-check")
                  ? "These can still change before your report. They are possibilities to test, not a diagnosis."
                  : at("combining")
                    ? "These are possibilities your AI specialists raised. Nothing is final yet, and it is not a diagnosis."
                    : "This is what each AI specialist thinks so far. Nothing is final yet, and it is not a diagnosis."}
              </p>
            )}
            <p className="border-l-2 border-[#c9a96e] pl-3 font-sans text-[13px] leading-relaxed text-[#5a5a5a]">
              <span className="font-semibold text-[#1a1a1a]">Why this takes a few minutes.</span> Your case is reviewed separately by five AI specialists. Each possible diagnosis is then checked against the criteria doctors use to confirm it, and a separate AI challenges the result before you see it.
            </p>
          </>
        )}
      </div>
    </InterviewShell>
  )
}
