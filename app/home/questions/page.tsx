"use client"

/**
 * "Answer more questions": the AI specialists that made a report go through
 * it again, with everything now in the person's record, and ask up to five
 * more questions. Each answer is saved to the record as it is given. Nothing
 * here changes the report: that happens only when the person asks for their
 * analysis to be updated (owner, 2027-01-01).
 *
 * The screens are the interview's own (components/interview/parts.tsx): the
 * panel working, the panel finished and waiting for Continue, one question
 * at a time, and the fixed urgent-care advice when an answer calls for it.
 */
import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowRight } from "lucide-react"
import { btn, btnGhost, InterviewShell, QuestionCard, RoundDots, RoundWait, specialistByline, UrgentCard, type GivenAnswer, type SpecialistState } from "@/components/interview/parts"
import { getMe } from "@/lib/accounts/client"
import { answerMore, loadHome, moreQuestions, startUpdate, updatesLeftLine, type MoreEvent, type MoreRound } from "@/lib/assistant/home-client"
import { redFlagForAnswer } from "@/lib/interview/red-flags"
import type { PanelMember, RedFlagCategory } from "@/lib/interview/types"

type Phase = "wait" | "question" | "done"

function QuestionsInner() {
  const router = useRouter()
  const params = useSearchParams()
  const [runId, setRunId] = useState<string | null>(null)
  const [panel, setPanel] = useState<PanelMember[]>([])
  const [states, setStates] = useState<Record<string, SpecialistState>>({})
  const [round, setRound] = useState<MoreRound | null>(null)
  /** The questions of this set still to answer, fixed when the set arrives. */
  const [todo, setTodo] = useState<MoreRound["questions"]>([])
  const [phase, setPhase] = useState<Phase>("wait")
  const [index, setIndex] = useState(0)
  const [given, setGiven] = useState<Record<string, GivenAnswer>>({})
  const [answeredNow, setAnsweredNow] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [urgent, setUrgent] = useState<RedFlagCategory | null>(null)
  const [updates, setUpdates] = useState<{ used: number; limit: number } | null>(null)
  const [updating, setUpdating] = useState(false)
  const urgentShown = useRef<RedFlagCategory[]>([])
  const afterUrgent = useRef<(() => void) | null>(null)
  const inFlight = useRef(false)
  /** Every answer given to the set on screen, and the saves queued for them (one request at a time). */
  const answers = useRef<Record<string, GivenAnswer>>({})
  const saving = useRef<Promise<void>>(Promise.resolve())
  const [finishing, setFinishing] = useState(false)

  const ask = useCallback(async (id: string) => {
    if (inFlight.current) return
    inFlight.current = true
    setError(null)
    setRound(null)
    setStates({})
    setPhase("wait")
    try {
      const got = await moreQuestions(id, (e: MoreEvent) => {
        if (e.type === "round-started") setPanel(e.panel)
        if (e.type === "specialist-done") setStates((s) => ({ ...s, [e.by]: { state: "done", questionCount: e.questionCount, enough: e.enough, focus: e.focus, leading: e.leading } }))
        if (e.type === "specialist-failed") setStates((s) => ({ ...s, [e.by]: { state: "failed" } }))
      })
      setPanel(got.panel)
      setRound(got.round)
      setTodo(got.round.questions.filter((q) => !got.round.answered.includes(q.id)))
      answers.current = {}
      setGiven({})
      setIndex(0)
    } catch (err: any) {
      setError(err?.message || "Your AI specialists could not finish. Please try again.")
    } finally {
      inFlight.current = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const me = await getMe()
      if (!alive) return
      // Home asks for the login and comes back here afterwards.
      if (!me.signedIn || !me.account) return router.replace("/home")
      const want = params.get("run")
      const id = (want && me.account.runs.some((r) => r.id === want) ? want : me.account.runs[0]?.id) || null
      if (!id) return router.replace("/home")
      setRunId(id)
      loadHome(id).then((h) => alive && h && h !== "signed-out" && setUpdates(h.updates))
      ask(id)
    })()
    return () => {
      alive = false
    }
  }, [ask, params, router])

  const home = runId ? `/home?run=${encodeURIComponent(runId)}` : "/home"

  function advance() {
    window.scrollTo({ top: 0 })
    if (index + 1 < todo.length) return setIndex(index + 1)
    // The last one: the answers are in the record before the page says so.
    setFinishing(true)
    saving.current.finally(() => {
      setFinishing(false)
      setPhase("done")
    })
  }

  function answer(g: GivenAnswer) {
    const q = todo[index]
    if (!runId || !q) return
    setGiven((prev) => ({ ...prev, [q.id]: g }))
    if (!given[q.id]) setAnsweredNow((n) => n + 1)
    answers.current = { ...answers.current, [q.id]: g }
    const all = Object.entries(answers.current).map(([qid, a]) => ({ qid, ...a }))
    setSaveError(false)
    saving.current = saving.current.then(() => answerMore(runId, all)).then((ok) => {
      if (!ok) setSaveError(true)
    })
    const flag = redFlagForAnswer(q, g, urgentShown.current)
    if (flag) {
      urgentShown.current = [...urgentShown.current, flag]
      afterUrgent.current = advance
      setUrgent(flag)
    } else advance()
  }

  async function update() {
    if (!runId || updating) return
    setUpdating(true)
    const result = await startUpdate(runId)
    if ("next" in result) return router.push(result.next)
    setUpdating(false)
    setError(result.error === "limit" ? "You have used all five updates of your analysis. Your answers are still kept in your record." : "Your analysis could not be updated. Please try again from your Home page.")
  }

  const footer = (
    <Link href={home} className="border border-[#d4c5b0] bg-white px-3 py-2 font-sans text-[0.8rem] text-[#1a1a1a] transition-colors hover:border-[#8b2500]">
      Back to your Home page
    </Link>
  )
  const errorBox = error && (
    <p className="border border-[#d9a08e] bg-[#fdf1ed] px-3 py-2 font-sans text-sm text-[#6d2010]" role="alert">
      {error}
    </p>
  )

  if (urgent) {
    return (
      <InterviewShell progress="Please read this">
        <UrgentCard
          category={urgent}
          onContinue={() => {
            setUrgent(null)
            const then = afterUrgent.current
            afterUrgent.current = null
            then?.()
          }}
        />
      </InterviewShell>
    )
  }

  if (finishing) {
    return (
      <InterviewShell progress="Saving your answers">
        <p className="font-sans text-sm text-[#5a5a5a]" aria-live="polite">
          Adding your answers to your record…
        </p>
      </InterviewShell>
    )
  }

  if (phase === "wait") {
    const shown: Record<string, SpecialistState> = Object.fromEntries(panel.map((p) => [p.type, states[p.type] ?? { state: "working" as const }]))
    // A set picked up again counts only the questions still to answer.
    const ready = round ? { ...round, questions: todo, specialists: round.specialists.map((s) => ({ ...s, questionCount: todo.filter((q) => q.by === s.by).length })) } : undefined
    return (
      <InterviewShell progress="More questions" footer={footer}>
        {panel.length > 0 && !error && (
          <RoundWait
            followUp
            panel={panel}
            states={shown}
            round={round?.round ?? 4}
            ready={ready}
            onContinue={() => (todo.length > 0 ? (setPhase("question"), window.scrollTo({ top: 0 })) : router.push(home))}
          />
        )}
        {panel.length === 0 && !error && <p className="font-sans text-sm text-[#5a5a5a]" aria-live="polite">Reaching your AI specialists…</p>}
        {error && (
          <>
            {errorBox}
            <button type="button" className={btnGhost} onClick={() => runId && ask(runId)}>
              Try again
            </button>
          </>
        )}
      </InterviewShell>
    )
  }

  if (phase === "question" && todo[index]) {
    const q = todo[index]
    return (
      <InterviewShell progress={`Question ${index + 1} of ${todo.length}`} onBack={index > 0 ? () => setIndex(index - 1) : undefined} footer={footer}>
        <RoundDots total={todo.length} index={index} />
        <QuestionCard key={q.id} label={specialistByline(q.by)} question={q} previous={given[q.id]} onAnswer={answer} />
        <p className="font-sans text-[13px] text-[#5a5a5a]">One tap is enough. Write more if you want to. Each answer is added to your record.</p>
        {saveError && (
          <p className="border border-[#d9a08e] bg-[#fdf1ed] px-3 py-2 font-sans text-sm text-[#6d2010]" role="alert">
            Your last answer could not be saved. Go back and answer it again.
          </p>
        )}
      </InterviewShell>
    )
  }

  // done
  const left = updates ? Math.max(0, updates.limit - updates.used) : null
  return (
    <InterviewShell progress="Added to your record" footer={footer}>
      <section className="border border-[#d4c5b0] border-t-2 border-t-[#8b2500] bg-white px-4 py-4 sm:px-5" data-more-done>
        <h1 className="mb-2 font-serif-body text-[1.25rem] font-semibold leading-snug text-[#1a1a1a]">
          {answeredNow === 1 ? "Your answer is in your record" : `Your ${answeredNow} answers are in your record`}
        </h1>
        <p className="font-sans text-[15px] leading-relaxed text-[#1a1a1a]">
          You can see them on your Home page and ask your AI specialists about them. Your report has not changed. It changes only when you ask for your analysis to be updated.
        </p>
      </section>
      {saveError && (
        <p className="border border-[#d9a08e] bg-[#fdf1ed] px-3 py-2 font-sans text-sm text-[#6d2010]" role="alert">
          One answer could not be saved. It will be asked again the next time you answer more questions.
        </p>
      )}
      {errorBox}
      <button type="button" data-primary-cta data-more-again className={btn} onClick={() => runId && ask(runId)}>
        Answer more questions <ArrowRight className="h-4 w-4" />
      </button>
      <Link href={home} className={btnGhost}>
        Back to your Home page
      </Link>
      <section className="border border-[#d4c5b0] bg-[#faf6f0] px-4 py-4 sm:px-5">
        <h2 className="font-serif-body text-[1.05rem] font-semibold text-[#1a1a1a]">Update my analysis</h2>
        <p className="mt-1 font-sans text-sm leading-relaxed text-[#5a5a5a]">
          A full new analysis takes your new answers into account. It takes about 6 minutes, and you check what we understood before it starts.
          {updates ? ` ${updatesLeftLine(updates)} An update is used when the new report is ready.` : ""}
        </p>
        <button type="button" className="mt-3 inline-flex items-center gap-2 bg-[#1a1a1a] px-5 py-2.5 font-sans text-sm font-semibold text-white hover:bg-black disabled:cursor-not-allowed disabled:opacity-50" onClick={update} disabled={updating || left === 0}>
          {updating ? "Preparing…" : "Update my analysis"}
        </button>
      </section>
    </InterviewShell>
  )
}

export default function MoreQuestionsPage() {
  return (
    <Suspense fallback={null}>
      <QuestionsInner />
    </Suspense>
  )
}
