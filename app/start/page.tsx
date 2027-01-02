"use client"

/**
 * The interview intake. A visitor writes a sentence or two (here or on the
 * homepage), answers a few instant questions while five AI specialists are
 * chosen and review what was written, then answers up to three rounds of
 * questions from those specialists. Between rounds a screen shows what each
 * is looking at and waits for Continue. Documents can be added on any screen and
 * are asked for once at the end. Then everything said is written up and
 * handed to "What we understood" (/start/review).
 *
 * State lives in localStorage (lib/interview/client.ts), so a reload or
 * "save and finish later" picks the interview up where it stopped.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight } from "lucide-react"
import { trackEvent } from "@/lib/session-tracker"
import { AGE_LIMITS, type AgeUnit } from "@/lib/age"
import {
  AGREEMENT_LINE,
  apiAnswer,
  apiDocument,
  apiFinish,
  apiFirstRead,
  apiPanel,
  apiRound,
  beginInterview,
  loadInterview,
  saveInterview,
  type ClientDocument,
  type ClientInterview,
  type RoundEvent,
} from "@/lib/interview/client"
import { redFlagForAnswer } from "@/lib/interview/red-flags"
import { distinctWants, ROUND_CEILING } from "@/lib/interview/rules"
import type { PanelMember, RedFlagCategory } from "@/lib/interview/types"
import { AddDocumentsSheet, DocumentList, DocumentUploader, DocumentsAsk, DOCUMENT_KINDS } from "@/components/interview/documents"
import { btn, btnGhost, CardLabel, FooterButton, InterviewShell, PanelStrip, QuestionCard, RoundDots, RoundWait, specialistByline, UrgentCard, type GivenAnswer, type SpecialistState } from "@/components/interview/parts"

const ONSET: [string, string][] = [
  ["less-1-month", "Less than a month ago"],
  ["1-3-months", "1–3 months ago"],
  ["3-6-months", "3–6 months ago"],
  ["6-12-months", "6–12 months ago"],
  ["1-2-years", "1–2 years ago"],
  ["more-2-years", "More than 2 years ago"],
]
const AFFECT = ["A little", "Some", "A lot", "I can’t do normal things"]
type OpeningKey = "agesex" | "onset" | "affect" | "tailored"

const openingList = (v: ClientInterview): OpeningKey[] => ["agesex", "onset", "affect", ...(v.tailored ? (["tailored"] as const) : [])]

export default function StartPage() {
  const router = useRouter()
  const [iv, setIv] = useState<ClientInterview | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [story, setStory] = useState("")
  const [ownWords, setOwnWords] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [urgent, setUrgent] = useState<RedFlagCategory | null>(null)
  const [waitStates, setWaitStates] = useState<Record<string, SpecialistState>>({})
  // The five, shown from the moment they are chosen. They join the saved interview once the server has saved them.
  const [chosen, setChosen] = useState<PanelMember[]>([])
  const [sheet, setSheet] = useState<null | "docs" | "saved">(null)
  const [age, setAge] = useState("")
  const [ageUnit, setAgeUnit] = useState<AgeUnit>("years")
  const ref = useRef<ClientInterview | null>(null)
  const inFlight = useRef<Set<number>>(new Set())
  const afterUrgent = useRef<(() => void) | null>(null)
  const reading = useRef<{ id: string; done: Promise<void> } | null>(null)

  const update = useCallback((fn: (v: ClientInterview) => ClientInterview) => {
    const current = ref.current
    if (!current) return
    const next = fn(current)
    ref.current = next
    saveInterview(next)
    setIv(next)
  }, [])

  // ---------------------------------------------------------------- rounds

  const fetchRound = useCallback(
    async (n: number) => {
      const v = ref.current
      if (!v || inFlight.current.has(n) || v.rounds.some((r) => r.round === n)) return
      inFlight.current.add(n)
      setWaitStates({})
      setError(null)
      try {
        const round = await apiRound(v.id, { round: n, openingAnswers: v.openingAnswers, answers: Object.values(v.answers) }, (e: RoundEvent) => {
          if (e.type === "specialist-done") setWaitStates((s) => ({ ...s, [e.by]: { state: "done", questionCount: e.questionCount, enough: e.enough, focus: e.focus, leading: e.leading } }))
          if (e.type === "specialist-failed") setWaitStates((s) => ({ ...s, [e.by]: { state: "failed" } }))
        })
        update((p) => {
          // No round came back (the interview is complete): go on to documents.
          if (!round) return p.phase === "wait" && p.round === n ? { ...p, phase: "documents" } : p
          // The round is kept, and the screen between rounds shows it until the visitor presses Continue.
          return { ...p, rounds: [...p.rounds.filter((r) => r.round !== n), round].sort((a, b) => a.round - b.round) }
        })
      } catch (err: any) {
        setError(err?.message || "Your AI specialists could not finish this round.")
      } finally {
        inFlight.current.delete(n)
      }
    },
    [update],
  )

  // Chooses the panel as soon as age and sex are known, then starts round 1
  // while the visitor answers the rest of the opening questions.
  const choosePanel = useCallback(async () => {
    const v = ref.current
    if (!v || v.panel.length === 5) return void fetchRound(1)
    try {
      // A visitor quicker than the read of their opening words: let it finish (it started first) instead of reading twice.
      if (reading.current?.id === v.id) await Promise.race([reading.current.done, new Promise((r) => setTimeout(r, 4000))])
      const { panel, tailored } = await apiPanel(v.id, v.openingAnswers, v.door === "documents" ? v.opening : undefined, (early) => setChosen(early.panel))
      // The tailored question is offered only if the visitor is still on the opening questions, and one already offered is kept.
      update((p) => ({ ...p, panel, tailored: p.tailored ?? (p.phase === "opening" ? tailored : null) }))
      void fetchRound(1)
    } catch (err: any) {
      setError(err?.message || "Your AI specialists could not be chosen. Please try again.")
    }
  }, [fetchRound, update])

  // Has the opening words read while the age and sex question is on screen, so
  // the panel can be chosen the moment it is answered. Best effort.
  const readAhead = useCallback(
    (id: string, ownWords?: string) => {
      if (reading.current?.id === id) return
      const done = apiFirstRead(id, ownWords)
        .then(({ tailored }) => {
          if (tailored) update((p) => (p.id === id && p.phase === "opening" && !p.tailored ? { ...p, tailored } : p))
        })
        .catch(() => {})
      reading.current = { id, done }
    },
    [update],
  )

  // ---------------------------------------------------------------- start / resume

  useEffect(() => {
    const saved = loadInterview()
    if (saved?.finished) {
      router.replace("/start/review")
      return
    }
    if (saved) {
      ref.current = saved
      setIv(saved)
      setAge(saved.openingAnswers.age ?? "")
      setAgeUnit(saved.openingAnswers.ageUnit ?? "years")
      // Pick up work that was under way when the page was left.
      // (A visitor who began on the home page arrives here with the age and sex question still to answer.)
      if (saved.phase === "opening" && saved.panel.length < 5 && !(saved.openingAnswers.age && saved.openingAnswers.sex)) readAhead(saved.id, saved.door === "documents" ? saved.opening : undefined)
      if (saved.openingAnswers.age && saved.openingAnswers.sex && saved.panel.length < 5) void choosePanel()
      else if (saved.panel.length === 5 && (saved.phase === "wait" || saved.rounds.length === 0)) void fetchRound(saved.phase === "wait" ? saved.round : 1)
    } else {
      try {
        setStory(sessionStorage.getItem("sl_story_draft") || "")
      } catch {
        /* ignore */
      }
    }
    setLoaded(true)
  }, [choosePanel, fetchRound, readAhead, router])

  const phase = iv?.phase
  const round = iv?.round
  useEffect(() => {
    if (!phase) return
    // Visit tracking: 1 opening questions, 2 the specialists' questions, 3 documents.
    trackEvent("step-view", { step: phase === "opening" || phase === "upload" ? 1 : phase === "documents" ? 3 : 2, data: { interview: phase, round } })
    window.scrollTo({ top: 0 })
  }, [phase, round])

  async function begin(door: "story" | "documents") {
    if (busy) return
    if (door === "story" && story.trim().length < 3) return setError("Please write a sentence about what has been happening.")
    setBusy(true)
    setError(null)
    try {
      const { interview, urgent: flag } = await beginInterview(door === "story" ? story : "", door)
      try {
        sessionStorage.removeItem("sl_story_draft")
      } catch {
        /* ignore */
      }
      ref.current = interview
      setIv(interview)
      if (door === "story") readAhead(interview.id)
      trackEvent("step-complete", { step: 0, data: { from: "start", door }, form: door === "story" ? { narrativeChars: story.trim().length } : undefined })
      if (flag) setUrgent(flag)
    } catch (err: any) {
      setError(err?.message || "We could not start your case. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  // ---------------------------------------------------------------- moving through

  // After the opening questions comes the first review: under way, or already finished and waiting to be read.
  function leaveOpening(v: ClientInterview): ClientInterview {
    return { ...v, phase: "wait", round: 1 }
  }

  function answerOpening(key: OpeningKey, patch: ClientInterview["openingAnswers"]) {
    const v = ref.current
    if (!v) return
    const openingAnswers = { ...v.openingAnswers, ...patch }
    const list = openingList(v)
    const at = list.indexOf(key)
    update((p) => (at + 1 < openingList(p).length ? { ...p, openingAnswers, index: at + 1 } : leaveOpening({ ...p, openingAnswers })))
    void apiAnswer(v.id, { openingAnswers }).catch(() => {})
    if (key === "agesex") void choosePanel()
    const flag = key === "tailored" ? redFlagForAnswer(null, { value: "text", text: patch.tailored?.answer }, v.urgentShown) : null
    if (flag) showUrgent(flag)
  }

  function showUrgent(flag: RedFlagCategory, then?: () => void) {
    update((p) => ({ ...p, urgentShown: [...p.urgentShown, flag] }))
    afterUrgent.current = then ?? null
    setUrgent(flag)
  }

  function advance() {
    update((p) => {
      const current = p.rounds.find((r) => r.round === p.round)
      if (current && p.index + 1 < current.questions.length) return { ...p, index: p.index + 1 }
      // Whether another round follows is the server's decision (moreRounds); the ceiling is only a guard.
      if (current?.moreRounds && p.round < ROUND_CEILING) return { ...p, phase: "wait", round: p.round + 1, index: 0 }
      return { ...p, phase: "documents" }
    })
    const v = ref.current
    if (v?.phase === "wait") void fetchRound(v.round)
  }

  function answerQuestion(given: GivenAnswer) {
    const v = ref.current
    const q = v?.rounds.find((r) => r.round === v.round)?.questions[v.index]
    if (!v || !q) return
    const answer = { qid: q.id, ...given }
    update((p) => ({ ...p, answers: { ...p.answers, [q.id]: answer } }))
    void apiAnswer(v.id, { answers: [answer] }).catch(() => {})
    const flag = redFlagForAnswer(q, answer, v.urgentShown)
    if (flag) showUrgent(flag, advance)
    else advance()
  }

  function back() {
    update((p) => {
      if (p.phase === "opening" && p.index > 0) return { ...p, index: p.index - 1 }
      if (p.phase === "question" && p.index > 0) return { ...p, index: p.index - 1 }
      const last = p.rounds.filter((r) => r.questions.length > 0).pop()
      if (p.phase === "documents" && last) return { ...p, phase: "question", round: last.round, index: last.questions.length - 1 }
      return p
    })
  }

  async function addDocument(doc: ClientDocument) {
    const v = ref.current
    if (!v) return
    // One entry per file; a file with lab values is shown by its values, not its raw text (the server does the same).
    update((p) => {
      const same = p.documents.find((d) => d.name === doc.name)
      const labs = doc.labs.length ? doc.labs : (same?.labs ?? [])
      const merged: ClientDocument = { name: doc.name, labs, text: labs.length ? undefined : (doc.text ?? same?.text) }
      return { ...p, documents: same ? p.documents.map((d) => (d === same ? merged : d)) : [...p.documents, merged] }
    })
    try {
      await apiDocument(v.id, { name: doc.name, text: doc.text, labs: doc.labs.length ? doc.labs : undefined })
    } catch (err: any) {
      setError(err?.message || "That document could not be added.")
      update((p) => ({ ...p, documents: p.documents.filter((d) => d.name !== doc.name) }))
    }
  }

  async function finish() {
    const v = ref.current
    if (!v || busy) return
    setBusy(true)
    setError(null)
    try {
      const out = await apiFinish(v.id, { openingAnswers: v.openingAnswers, answers: Object.values(v.answers) })
      for (const [k, value] of Object.entries(out.keys)) localStorage.setItem(k, JSON.stringify(value))
      // Anything read or decided for an earlier version of this history no longer applies.
      for (const k of ["step5PreviewParse", "mappedSymptoms", "step6Data", "sl_last_run", "sl_pending_run"]) localStorage.removeItem(k)
      for (const k of ["analysisResults", "analysisInputsKey", "originalAnalysisResults", "clinicalRequestId"]) sessionStorage.removeItem(k)
      localStorage.setItem("sl_interview_unknown", JSON.stringify(out.unknown))
      update((p) => ({ ...p, finished: true }))
      trackEvent("step-complete", { step: 3, form: { narrativeChars: String((out.keys.step2Data as any)?.primaryConcern || "").length, labResultCount: ((out.keys.step3Data as any)?.labResults || []).length } })
      router.push("/start/review")
    } catch (err: any) {
      setError(err?.message || "We could not put your answers together. Please try again.")
      setBusy(false)
    }
  }

  // ---------------------------------------------------------------- screens

  if (!loaded) return <InterviewShell progress="">{null}</InterviewShell>

  const errorBox = error && (
    <p className="border border-[#d9a08e] bg-[#fdf1ed] px-3 py-2 font-sans text-sm text-[#6d2010]" role="alert">
      {error}
    </p>
  )

  // The first screen, for someone who arrives here without coming through the homepage.
  if (!iv) {
    return (
      <InterviewShell progress="Free during early access">
        <h1 className="font-serif text-[1.75rem] leading-[1.12] tracking-[-0.01em] text-[#1a1a1a] [text-wrap:balance] sm:text-[2.2rem]">
          Still no diagnosis? Five AI specialists will give your case a <em className="text-[#8b2500]">second look.</em>
        </h1>
        <p className="font-serif-body text-base leading-relaxed text-[#5a5a5a]">A sentence or two is enough to start. They will review it and ask you what they need to know.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void begin("story")
          }}
          className="border border-[#d4c5b0] border-t-2 border-t-[#8b2500] bg-white focus-within:ring-2 focus-within:ring-[#8b2500]"
        >
          <label htmlFor="story" className="block px-4 pt-2.5 font-sans text-[11px] font-semibold uppercase tracking-[0.07em] text-[#8b2500]">
            Your symptoms and experience
          </label>
          <textarea
            id="story"
            rows={4}
            maxLength={100_000}
            value={story}
            onChange={(e) => setStory(e.target.value)}
            placeholder="I’ve been exhausted for months and my legs feel weak. I get dizzy when I stand up, and my tests keep coming back normal…"
            className="block w-full resize-none border-0 bg-transparent px-4 pb-3 pt-1.5 font-serif-body text-[17px] leading-relaxed text-[#1a1a1a] placeholder:text-[#94897b] focus:outline-none focus:ring-0"
          />
          <div className="border-t border-[#d4c5b0] bg-[#faf6f0] p-2.5">
            <button type="submit" data-primary-cta className={btn} disabled={busy}>
              {busy ? "Starting…" : "Start my case"} <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </form>
        {errorBox}
        <p className="font-sans text-xs leading-relaxed text-[#5a5a5a]">
          {AGREEMENT_LINE.replace(" our terms and privacy policy. SecondLook does not diagnose.", "")} our{" "}
          <a href="/legal/terms" className="text-[#8b2500] underline underline-offset-2">terms</a> and{" "}
          <a href="/legal/privacy" className="text-[#8b2500] underline underline-offset-2">privacy policy</a>. SecondLook does not diagnose.
        </p>
        <p className="font-sans text-sm text-[#5a5a5a]">
          or{" "}
          <button type="button" onClick={() => void begin("documents")} disabled={busy} className="font-medium text-[#8b2500] underline underline-offset-[3px] hover:text-[#6d1d00]">
            I have my documents
          </button>
        </p>
      </InterviewShell>
    )
  }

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

  const canFinish = !!iv.openingAnswers.age && !!iv.openingAnswers.sex
  const footer = (
    <>
      <FooterButton onClick={() => setSheet("docs")}>+ Add documents{iv.documents.length ? ` (${iv.documents.length})` : ""}</FooterButton>
      {iv.phase === "opening" || iv.phase === "upload" ? (
        <FooterButton onClick={() => setSheet("saved")}>Save and finish later</FooterButton>
      ) : (
        <FooterButton primary disabled={!canFinish} onClick={() => update((p) => ({ ...p, phase: "documents" }))}>
          Show my result now
        </FooterButton>
      )}
    </>
  )
  const sheets = (
    <>
      {sheet === "docs" && <AddDocumentsSheet documents={iv.documents} onAdd={addDocument} onClose={() => setSheet(null)} />}
      {sheet === "saved" && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(40,30,20,0.4)] sm:items-center" role="dialog" aria-modal="true" aria-label="Saved" onClick={(e) => e.target === e.currentTarget && setSheet(null)}>
          <div className="flex w-full max-w-[600px] flex-col gap-3 border-t-2 border-[#8b2500] bg-[#f5f0eb] px-4 py-5 sm:px-6">
            <h2 className="font-serif-body text-[1.2rem] font-semibold text-[#1a1a1a]">Saved</h2>
            <p className="font-sans text-sm text-[#5a5a5a]">Your answers are saved on this device. Come back to this page on the same device to carry on where you stopped.</p>
            <button type="button" className={btnGhost} onClick={() => setSheet(null)}>
              Close
            </button>
          </div>
        </div>
      )}
    </>
  )

  // Documents first: add them, say anything else, then the opening questions.
  if (iv.phase === "upload") {
    const ready = iv.documents.length > 0 || ownWords.trim().length >= 3
    return (
      <InterviewShell progress="Your documents">
        <h1 className="font-serif-body text-[1.35rem] font-semibold leading-snug text-[#1a1a1a]">Add your documents</h1>
        <p className="font-serif-body text-base leading-relaxed text-[#5a5a5a]">{DOCUMENT_KINDS} Take a photo or choose a file.</p>
        <DocumentUploader onAdd={addDocument} />
        {iv.documents.length > 0 && (
          <>
            <h2 className="font-serif-body text-[1.1rem] font-semibold text-[#1a1a1a]">{iv.documents.length === 1 ? "We read your document" : "We read your documents"}</h2>
            <p className="-mt-2 font-sans text-sm text-[#5a5a5a]">Your AI specialists will have this. You can correct anything later.</p>
            <DocumentList documents={iv.documents} />
          </>
        )}
        <label className="block">
          <span className="mb-1.5 block font-sans text-[11px] font-semibold uppercase tracking-[0.07em] text-[#8b2500]">Anything to add in your own words?</span>
          <textarea
            rows={3}
            maxLength={20_000}
            value={ownWords}
            onChange={(e) => setOwnWords(e.target.value)}
            placeholder="Optional. What has been happening, and what you most want explained."
            className="block w-full resize-none rounded-none border border-[#d4c5b0] bg-white px-3 py-2.5 font-serif-body text-base leading-relaxed text-[#1a1a1a] placeholder:text-[#94897b] focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[#8b2500]"
          />
        </label>
        {errorBox}
        <button type="button" data-primary-cta className={btn} disabled={!ready} onClick={() => {
            update((p) => ({ ...p, opening: ownWords.trim(), phase: "opening", index: 0 }))
            readAhead(iv.id, ownWords.trim())
          }}
        >
          Continue <ArrowRight className="h-4 w-4" />
        </button>
      </InterviewShell>
    )
  }

  if (iv.phase === "opening") {
    const list = openingList(iv)
    const key = list[Math.min(iv.index, list.length - 1)]
    const label = "First, a few questions"
    const panelShown = iv.panel.length === 5 ? iv.panel : chosen
    const count = `${iv.index + 1} of ${list.length}`
    const limits = AGE_LIMITS[ageUnit]
    const ageOk = /^\d+$/.test(age) && Number(age) >= limits.min && Number(age) <= limits.max
    return (
      <InterviewShell progress="Getting started" onBack={iv.index > 0 ? back : undefined} footer={footer}>
        {iv.documents.length > 0 && <p className="self-end border border-[#d4c5b0] bg-white px-3 py-1.5 font-sans text-xs text-[#5a5a5a]">{iv.documents.length} document{iv.documents.length > 1 ? "s" : ""} added</p>}
        {iv.opening && <p className="max-w-[88%] self-end bg-[#8b2500] px-3.5 py-2.5 font-sans text-[15px] leading-relaxed text-white">{iv.opening}</p>}
        {/* The choice needs the age and sex: until they are answered there is nothing to fill in. */}
        <PanelStrip panel={panelShown} reviewing={panelShown.length === 5} waiting={!(iv.openingAnswers.age && iv.openingAnswers.sex)} />
        {key === "agesex" && (
          <section className="border border-[#d4c5b0] border-t-2 border-t-[#8b2500] bg-white px-4 py-4 sm:px-5">
            <CardLabel aside={count}>{label}</CardLabel>
            <h1 className="mb-4 font-serif-body text-[1.2rem] leading-snug text-[#1a1a1a] sm:text-[1.3rem]">How old are you, and what sex were you at birth?</h1>
            <div className="mb-3 flex gap-2">
              <input
                type="number"
                inputMode="numeric"
                aria-label="Age"
                placeholder="Age"
                min={limits.min}
                max={limits.max}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="min-w-0 flex-1 rounded-none border border-[#d4c5b0] bg-white px-3 py-2.5 font-serif-body text-base focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[#8b2500]"
              />
              <select aria-label="Age unit" value={ageUnit} onChange={(e) => setAgeUnit(e.target.value as AgeUnit)} className="rounded-none border border-[#d4c5b0] bg-white px-2 py-2.5 font-sans text-[15px] focus:outline-none focus:ring-2 focus:ring-[#8b2500]">
                <option value="years">years</option>
                <option value="months">months</option>
                <option value="weeks">weeks</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Sex at birth">
              {(["female", "male", "other"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  data-primary-cta
                  disabled={!ageOk}
                  aria-pressed={iv.openingAnswers.sex === s}
                  onClick={() => answerOpening("agesex", { age: String(Number(age)), ageUnit, sex: s })}
                  className="border border-[#d4c5b0] bg-white px-4 py-2.5 font-sans text-[15px] text-[#1a1a1a] transition-colors hover:border-[#8b2500] hover:text-[#8b2500] disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:border-[#8b2500] aria-pressed:bg-[#8b2500] aria-pressed:text-white"
                >
                  {s === "female" ? "Female" : s === "male" ? "Male" : "Other"}
                </button>
              ))}
            </div>
            <p className="mt-3 font-sans text-xs text-[#5a5a5a]">{ageOk ? "For a baby under 1 year, choose months or weeks." : "Enter an age first. For a baby under 1 year, choose months or weeks."}</p>
          </section>
        )}
        {key === "onset" && (
          <QuestionCard
            key="onset"
            label={label}
            count={count}
            question={{ text: "When did this begin?", why: "", kind: "choice", options: ONSET.map(([, l]) => l) }}
            previous={iv.openingAnswers.onset ? { value: "choice", choice: ONSET.find(([id]) => id === iv.openingAnswers.onset)?.[1] } : undefined}
            onAnswer={(a) => answerOpening("onset", { onset: ONSET.find(([, l]) => l === a.choice)?.[0] })}
          />
        )}
        {key === "affect" && (
          <QuestionCard
            key="affect"
            label={label}
            count={count}
            question={{ text: "How much is it affecting your daily life?", why: "", kind: "choice", options: AFFECT }}
            previous={typeof iv.openingAnswers.affect === "number" ? { value: "choice", choice: AFFECT[iv.openingAnswers.affect] } : undefined}
            onAnswer={(a) => answerOpening("affect", { affect: a.choice ? Math.max(0, AFFECT.indexOf(a.choice)) : undefined })}
          />
        )}
        {key === "tailored" && iv.tailored && (
          <QuestionCard
            key="tailored"
            label={label}
            count={count}
            question={{ text: iv.tailored.question, why: "", kind: "choice", options: iv.tailored.options }}
            onAnswer={(a) => answerOpening("tailored", { tailored: { question: iv.tailored!.question, answer: [a.choice, a.text].filter(Boolean).join(". ") || "Not sure" } })}
          />
        )}
        {errorBox}
        {sheets}
      </InterviewShell>
    )
  }

  if (iv.phase === "wait") {
    const states: Record<string, SpecialistState> = Object.fromEntries(iv.panel.map((p) => [p.type, waitStates[p.type] ?? { state: "working" as const }]))
    const ready = iv.rounds.find((r) => r.round === iv.round)
    return (
      <InterviewShell progress={iv.round > 1 ? `Round ${iv.round - 1} complete` : ready ? "First review complete" : "Almost ready"} footer={footer}>
        {iv.panel.length === 5 ? (
          <RoundWait
            panel={iv.panel}
            states={states}
            round={iv.round}
            previous={iv.rounds.find((r) => r.round === iv.round - 1)}
            ready={ready}
            onContinue={() => update((p) => (ready && ready.questions.length > 0 ? { ...p, phase: "question", index: 0 } : { ...p, phase: "documents" }))}
          />
        ) : (
          <PanelStrip panel={chosen} reviewing={chosen.length === 5} />
        )}
        {error && (
          <>
            {errorBox}
            <button type="button" className={btnGhost} onClick={() => void (iv.panel.length === 5 ? fetchRound(iv.round) : choosePanel())}>
              Try again
            </button>
            <button type="button" className={btn} onClick={() => update((p) => ({ ...p, phase: "documents" }))}>
              Continue to my result
            </button>
          </>
        )}
        {sheets}
      </InterviewShell>
    )
  }

  if (iv.phase === "question") {
    const current = iv.rounds.find((r) => r.round === iv.round)
    const q = current?.questions[iv.index]
    if (!current || !q) {
      return (
        <InterviewShell progress="" footer={footer}>
          <button type="button" className={btn} onClick={() => update((p) => ({ ...p, phase: "documents" }))}>
            Continue
          </button>
        </InterviewShell>
      )
    }
    return (
      <InterviewShell progress={`Round ${iv.round} · question ${iv.index + 1} of ${current.questions.length}`} onBack={iv.index > 0 ? back : undefined} footer={footer}>
        <RoundDots total={current.questions.length} index={iv.index} />
        <QuestionCard key={q.id} label={specialistByline(q.by)} question={q} previous={iv.answers[q.id]} onAnswer={answerQuestion} />
        <p className="font-sans text-[13px] text-[#5a5a5a]">One tap is enough. Write more if you want to.</p>
        {errorBox}
        {sheets}
      </InterviewShell>
    )
  }

  // documents
  return (
    <InterviewShell progress="Interview complete" onBack={iv.rounds.some((r) => r.questions.length > 0) ? back : undefined}>
      <DocumentsAsk documents={iv.documents} wants={distinctWants(iv.rounds.flatMap((r) => r.wants))} busy={busy} onAdd={() => setSheet("docs")} onContinue={finish} />
      {errorBox}
      {sheets}
    </InterviewShell>
  )
}
