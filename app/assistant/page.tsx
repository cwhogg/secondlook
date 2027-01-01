"use client"

import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowUpRight, Check, FileText, Loader2, Plus, Send, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react"
import { Layout } from "@/components/layout"
import { SaveCard } from "@/components/account/save-card"
import { UnifiedFileUpload } from "@/components/unified-file-upload"
import { currentRunId, getMe, openSavedReport, saveCurrentRun, type Me } from "@/lib/accounts/client"
import type { Addition, AssistantMessage, Statement } from "@/lib/types/assistant"

interface CaseState {
  report: { id: string; createdAt: string; refined: boolean; ranking: { name: string; score: number }[]; integrativeId?: string; urgentSigns: string[] }
  checklist: { key: string; group: string; text: string; detail?: string; done: boolean }[]
  additions: Addition[]
  messages: AssistantMessage[]
  changes: null | {
    previousCreatedAt: string
    rows: { name: string; score: number; previousRank: number | null; previousScore: number | null }[]
    dropped: string[]
  }
}

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })
const post = (path: string, body: unknown, method = "POST") =>
  fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })

const KIND_LABEL: Record<Statement["kind"], string> = {
  case: "About your case",
  condition: "About the condition",
  "not-established": "Not established",
  general: "",
}

/** One answer: statements grouped by where they come from, each group visibly labelled. */
function Answer({ message, onFeedback }: { message: AssistantMessage; onFeedback: (v: "up" | "down") => void }) {
  const groups: { kind: Statement["kind"]; items: Statement[] }[] = []
  for (const s of message.statements || []) {
    const last = groups[groups.length - 1]
    if (last && last.kind === s.kind) last.items.push(s)
    else groups.push({ kind: s.kind, items: [s] })
  }
  const record = new Map((message.recordItems || []).map((r) => [r.id, r]))
  const sources = new Map((message.sources || []).map((s) => [s.id, s]))
  return (
    <div className="space-y-3">
      {groups.map((g, gi) => (
        <div
          key={gi}
          className={
            g.kind === "condition"
              ? "border-l-4 border-[#8b2500] bg-white pl-4 pr-3 py-3"
              : g.kind === "not-established"
                ? "border border-dashed border-gray-400 bg-[#faf6f0] px-4 py-3"
                : g.kind === "case"
                  ? "border-l-4 border-[#c9b8a0] bg-white pl-4 pr-3 py-3"
                  : "px-1"
          }
        >
          {KIND_LABEL[g.kind] && (
            <p className={`text-[11px] font-semibold uppercase tracking-wider mb-1.5 ${g.kind === "condition" ? "text-[#8b2500]" : "text-gray-500"}`}>
              {KIND_LABEL[g.kind]}
            </p>
          )}
          <div className="space-y-2.5">
            {g.items.map((s, i) => (
              <div key={i}>
                <p className={`leading-relaxed ${g.kind === "general" ? "text-gray-700" : "text-gray-900"}`}>{s.text}</p>
                {s.cites.length > 0 && (
                  <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600">
                    {s.cites.map((c) => {
                      const src = sources.get(c)
                      if (src) {
                        const label = `${src.sourceName}${src.date ? ` · ${src.date}` : ""} · ${src.title.length > 70 ? `${src.title.slice(0, 70)}…` : src.title}`
                        return src.url ? (
                          <a key={c} href={src.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[#8b2500] underline underline-offset-2">
                            {label}
                            <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        ) : (
                          <span key={c}>{label}</span>
                        )
                      }
                      const rec = record.get(c)
                      return rec ? (
                        <span key={c} title={rec.text} className="cursor-help border-b border-dotted border-gray-400">
                          {rec.label}
                        </span>
                      ) : null
                    })}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="flex items-center gap-1 text-gray-500">
        <span className="text-xs mr-1">Was this useful?</span>
        {(["up", "down"] as const).map((v) => (
          <button
            key={v}
            onClick={() => onFeedback(v)}
            aria-label={v === "up" ? "Useful" : "Not useful"}
            aria-pressed={message.feedback === v}
            className={`p-1.5 rounded hover:bg-white ${message.feedback === v ? "text-[#8b2500]" : ""}`}
          >
            {v === "up" ? <ThumbsUp className="h-4 w-4" /> : <ThumbsDown className="h-4 w-4" />}
          </button>
        ))}
      </div>
    </div>
  )
}

function AssistantInner() {
  const router = useRouter()
  const params = useSearchParams()
  const [me, setMe] = useState<Me | null>(null)
  const [runId, setRunId] = useState<string | null>(null)
  const [state, setState] = useState<CaseState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [question, setQuestion] = useState("")
  const [about, setAbout] = useState<string | null>(params.get("about"))
  const [asking, setAsking] = useState(false)
  const [status, setStatus] = useState("")
  const [askError, setAskError] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ kind: "note" | "document"; text: string; sourceName?: string } | null>(null)
  const [savingDraft, setSavingDraft] = useState(false)
  const [updating, setUpdating] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)

  // Who is here, and which report are we talking about?
  const resolve = useCallback(async () => {
    const m = await getMe()
    setMe(m)
    if (!m.signedIn || !m.account) return
    let account = m.account
    const wanted = params.get("run") || currentRunId()
    // A report this browser is showing but the account does not hold yet: save it first.
    if (wanted && !account.runs.some((r) => r.id === wanted)) account = (await saveCurrentRun()) || account
    const id = (wanted && account.runs.some((r) => r.id === wanted) ? wanted : account.runs[0]?.id) || null
    setMe({ signedIn: true, account })
    setRunId(id)
  }, [params])
  useEffect(() => {
    resolve()
  }, [resolve])

  const load = useCallback(async (id: string) => {
    setLoadError(null)
    const res = await fetch(`/api/assistant/${encodeURIComponent(id)}`, { cache: "no-store" })
    if (res.status !== 200) return setLoadError("That report could not be loaded.")
    setState(await res.json())
  }, [])
  useEffect(() => {
    if (runId) load(runId)
  }, [runId, load])
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" })
  }, [state?.messages.length, status])

  async function ask(text: string, attached: string | null) {
    if (!runId || asking || text.trim().length < 2) return
    setAsking(true)
    setAskError(null)
    setStatus("Reading your question…")
    setState((s) => (s ? { ...s, messages: [...s.messages, { id: `tmp_${Date.now()}`, role: "user", at: new Date().toISOString(), text, ...(attached ? { about: attached } : {}) }] } : s))
    setQuestion("")
    setAbout(null)
    try {
      const res = await post(`/api/assistant/${encodeURIComponent(runId)}/ask`, { question: text, ...(attached ? { about: attached } : {}) })
      if (res.status === 429) throw new Error("You have asked a lot of questions in a short time. Please try again in a little while.")
      if (!res.ok || !res.body) throw new Error("That question could not be sent. Please try again.")
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let done = false
      while (!done) {
        const chunk = await reader.read()
        if (chunk.done) break
        buffer += decoder.decode(chunk.value, { stream: true })
        const events = buffer.split("\n\n")
        buffer = events.pop() || ""
        for (const raw of events) {
          const line = raw.split("\n").find((l) => l.startsWith("data: "))
          if (!line) continue
          const evt = JSON.parse(line.slice(6))
          if (evt.type === "status") setStatus(evt.text)
          if (evt.type === "answer") {
            setState((s) => (s ? { ...s, messages: [...s.messages, evt.message] } : s))
            done = true
          }
          if (evt.type === "error") throw new Error(evt.error)
        }
      }
      // The connection can drop on a phone; the answer is saved either way, so reload the conversation.
      if (!done) await load(runId)
    } catch (err: any) {
      setAskError(err?.message || "Something went wrong. Please try again.")
    } finally {
      setAsking(false)
      setStatus("")
    }
  }

  async function feedback(messageId: string, value: "up" | "down") {
    if (!runId) return
    setState((s) => (s ? { ...s, messages: s.messages.map((m) => (m.id === messageId ? { ...m, feedback: value } : m)) } : s))
    await post(`/api/assistant/${encodeURIComponent(runId)}/feedback`, { messageId, value })
  }

  async function tick(key: string, done: boolean) {
    if (!runId) return
    setState((s) => (s ? { ...s, checklist: s.checklist.map((i) => (i.key === key ? { ...i, done } : i)) } : s))
    await post(`/api/assistant/${encodeURIComponent(runId)}/checklist`, { key, done })
  }

  async function saveDraft() {
    if (!runId || !draft || draft.text.trim().length < 3) return
    setSavingDraft(true)
    const res = await post(`/api/assistant/${encodeURIComponent(runId)}/additions`, draft)
    setSavingDraft(false)
    if (res.status === 200) {
      const data = await res.json()
      setState((s) => (s ? { ...s, additions: data.additions } : s))
      setDraft(null)
    }
  }
  async function removeAddition(id: string) {
    if (!runId) return
    const res = await post(`/api/assistant/${encodeURIComponent(runId)}/additions`, { id }, "DELETE")
    if (res.status === 200) {
      const data = await res.json()
      setState((s) => (s ? { ...s, additions: data.additions } : s))
    }
  }

  async function updateAnalysis() {
    if (!runId) return
    setUpdating(true)
    const res = await post(`/api/assistant/${encodeURIComponent(runId)}/update`, {})
    if (res.status !== 200) return setUpdating(false)
    const { intake, complete } = await res.json()
    try {
      // Put the fuller answers back into the intake; the Review step re-reads them.
      for (const k of ["step1Data", "step2Data", "step3Data"] as const) if (intake[k]) localStorage.setItem(k, JSON.stringify(intake[k]))
      localStorage.removeItem("step5Data")
      localStorage.removeItem("step5PreviewParse")
      for (const k of ["analysisResults", "analysisInputsKey", "originalAnalysisResults", "clinicalRequestId"]) sessionStorage.removeItem(k)
    } catch {
      /* storage unavailable */
    }
    // The fuller history is checked on "What we understood" before anything runs.
    router.push(complete ? "/start/review" : "/start")
  }

  async function openReport(path: string) {
    if (runId && (await openSavedReport(runId))) router.push(path)
  }

  // ---- not signed in: the assistant needs somewhere to keep the conversation ----
  if (me && !me.signedIn) {
    return (
      <div className="max-w-lg mx-auto px-4 py-10 sm:py-14">
        <SaveCard
          source="results"
          heading="Create a free login to ask about your report"
          intro={
            <>
              <p>
                The assistant answers from your own report and from named sources it looks up. It needs a login so your
                report and your conversation are kept and you can come back to them.
              </p>
              <p className="text-sm text-gray-600">Email and password only. You can download or delete everything at any time.</p>
            </>
          }
          onDone={() => resolve()}
        />
      </div>
    )
  }
  if (!me || (runId && !state && !loadError)) {
    return (
      <div className="py-24 flex justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#8b2500]" aria-label="Loading" />
      </div>
    )
  }
  if (!runId || !state) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14 text-center">
        <h1 className="font-serif text-2xl font-bold text-gray-900">No report to ask about yet</h1>
        <p className="mt-2 text-gray-700">{loadError || "Run an analysis first. The assistant answers questions about your report."}</p>
        <Link href="/step-1" className="mt-5 inline-block bg-[#8b2500] hover:bg-[#6d1d00] text-white font-semibold px-5 py-3">
          Start an analysis
        </Link>
      </div>
    )
  }

  const top = state.report.ranking[0]?.name
  const starters = [
    top ? `Why is ${top} first on my list?` : "Why is the first condition at the top of my list?",
    "Which test should I ask my doctor about first, and why?",
    top ? `What is known about the outlook for ${top}?` : "What is known about the outlook?",
  ]
  const runs = me.account?.runs || []
  const groups = [...new Set(state.checklist.map((i) => i.group))]
  const card = "bg-white border border-[#d4c5b0] p-4 sm:p-5"

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 sm:py-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      {/* ---- conversation ---- */}
      <section className="min-w-0" aria-label="Conversation">
        <h1 className="font-serif text-3xl font-bold text-gray-900">Ask about your report</h1>
        <p className="mt-1 text-sm text-gray-600 max-w-2xl">
          I answer from your report and from sources I look up for your question, and I mark which is which. Where the
          sources do not settle something, I say it is not established. I cannot diagnose or replace your doctor.
        </p>

        <div className="mt-5 space-y-5">
          {state.messages.length === 0 && (
            <div className={card}>
              <p className="text-sm font-semibold text-gray-900 mb-2">Some places to start</p>
              <div className="flex flex-col items-start gap-2">
                {starters.map((s) => (
                  <button key={s} onClick={() => ask(s, null)} disabled={asking} className="text-left text-[#8b2500] underline underline-offset-2 hover:text-[#6d1d00]">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {state.messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="ml-auto max-w-[85%] bg-[#8b2500] text-white px-4 py-3">
                {m.about && <p className="text-xs opacity-80 mb-1">About: {m.about}</p>}
                <p className="whitespace-pre-wrap break-words">{m.text}</p>
              </div>
            ) : m.error ? (
              <p key={m.id} className="text-sm text-gray-600 italic">That answer could not be completed.</p>
            ) : (
              <Answer key={m.id} message={m} onFeedback={(v) => feedback(m.id, v)} />
            ),
          )}
          {asking && (
            <p className="flex items-center gap-2 text-sm text-gray-700" role="status">
              <Loader2 className="h-4 w-4 animate-spin text-[#8b2500]" aria-hidden="true" />
              {status || "Working…"}
            </p>
          )}
          {askError && (
            <p role="alert" className="text-sm text-red-700">
              {askError}
            </p>
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            ask(question, about)
          }}
          className="mt-5 bg-white border border-[#d4c5b0] p-3"
        >
          {about && (
            <p className="mb-2 inline-flex items-center gap-2 bg-[#faf6f0] border border-[#e5d9c8] px-2.5 py-1 text-xs text-gray-800">
              About: {about}
              <button type="button" onClick={() => setAbout(null)} aria-label="Remove">
                <X className="h-3.5 w-3.5" />
              </button>
            </p>
          )}
          <label htmlFor="assistant-question" className="sr-only">
            Your question
          </label>
          <textarea
            id="assistant-question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                ask(question, about)
              }
            }}
            rows={2}
            maxLength={1500}
            placeholder={about ? "What would you like to know about this?" : "Ask a question about your report"}
            className="w-full resize-y border-0 focus:outline-none focus:ring-0 text-base text-gray-900 placeholder:text-gray-400"
          />
          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#eee5d8]">
            <p className="text-xs text-gray-500">Answers take about 20 seconds. In an emergency, call your local emergency number.</p>
            <button
              type="submit"
              disabled={asking || question.trim().length < 2}
              className="inline-flex items-center gap-2 bg-[#8b2500] hover:bg-[#6d1d00] disabled:opacity-50 text-white font-semibold px-4 py-2 text-sm"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Ask
            </button>
          </div>
        </form>
      </section>

      {/* ---- the case ---- */}
      <aside className="min-w-0 space-y-5">
        <section className={card} aria-label="Your report">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Your report</p>
          {runs.length > 1 ? (
            <select
              value={runId}
              onChange={(e) => {
                setState(null)
                setRunId(e.target.value)
              }}
              aria-label="Choose a report"
              className="mt-1 w-full border border-gray-300 bg-white px-2 py-1.5 text-sm font-semibold"
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {day(r.createdAt)}
                </option>
              ))}
            </select>
          ) : (
            <p className="mt-1 font-semibold text-gray-900">{day(state.report.createdAt)}</p>
          )}
          <ol className="mt-3 space-y-1.5 text-sm">
            {state.report.ranking.slice(0, 3).map((r, i) => (
              <li key={r.name} className="flex gap-2">
                <span className="text-gray-500 tabular-nums">{i + 1}.</span>
                <span className="min-w-0 break-words text-gray-900">{r.name}</span>
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-col items-start gap-1.5 text-sm">
            <button onClick={() => openReport("/results/analysis")} className="inline-flex items-center gap-1.5 text-[#8b2500] underline underline-offset-2">
              <FileText className="h-4 w-4" aria-hidden="true" />
              Open the full report
            </button>
            {state.report.integrativeId ? (
              <Link href={`/results/integrative/${state.report.integrativeId}`} className="text-amber-800 underline underline-offset-2">
                Integrative-medicine perspective
              </Link>
            ) : (
              <Link href={`/analysis-integrative?clinicalRequestId=${encodeURIComponent(runId)}`} className="text-amber-800 underline underline-offset-2">
                Add an integrative-medicine perspective (free)
              </Link>
            )}
            <Link href="/account" className="text-gray-700 underline underline-offset-2">
              My reports and data
            </Link>
          </div>
        </section>

        {state.changes && (
          <section className={card} aria-label="What changed">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Since your report of {day(state.changes.previousCreatedAt)}</p>
            <ul className="mt-2 space-y-1.5 text-sm">
              {state.changes.rows.slice(0, 5).map((r, i) => (
                <li key={r.name} className="flex gap-2">
                  <span className="text-gray-500 tabular-nums">{i + 1}.</span>
                  <span className="min-w-0 break-words">
                    {r.name}{" "}
                    <span className="text-gray-600">
                      {r.previousRank === null ? "(not on the earlier list under this name)" : r.previousRank === i + 1 ? "(same place)" : `(was ${r.previousRank})`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {state.changes.dropped.length > 0 && (
              <p className="mt-2 text-sm text-gray-600">No longer near the top: {state.changes.dropped.join("; ")}.</p>
            )}
          </section>
        )}

        {state.checklist.length > 0 && (
          <section className={card} aria-label="Next steps">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Next steps from your report</p>
            <p className="mt-1 text-xs text-gray-600">Tick them off as you go.</p>
            {groups.map((g) => (
              <div key={g} className="mt-3">
                <p className="text-sm font-semibold text-gray-900">{g}</p>
                <ul className="mt-1.5 space-y-2">
                  {state.checklist.filter((i) => i.group === g).map((i) => (
                    <li key={i.key} className="flex items-start gap-2.5 text-sm">
                      <button
                        onClick={() => tick(i.key, !i.done)}
                        role="checkbox"
                        aria-checked={i.done}
                        aria-label={i.text}
                        className={`mt-0.5 h-5 w-5 shrink-0 border flex items-center justify-center ${i.done ? "bg-[#1a7f4b] border-[#1a7f4b] text-white" : "bg-white border-gray-400"}`}
                      >
                        {i.done && <Check className="h-3.5 w-3.5" />}
                      </button>
                      <span className="min-w-0">
                        <span className={`break-words ${i.done ? "text-gray-500 line-through" : "text-gray-900"}`}>{i.text}</span>{" "}
                        <button
                          onClick={() => {
                            setAbout(`${g.replace(/s to .*/, "")}: ${i.text}`.slice(0, 280))
                            document.getElementById("assistant-question")?.focus()
                          }}
                          className="text-xs text-[#8b2500] underline underline-offset-2 whitespace-nowrap"
                        >
                          Ask about this
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )}

        <section className={card} aria-label="Add new information">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Add new information</p>
          <p className="mt-1 text-sm text-gray-700">
            A new test result, a letter, or something that changed. You check it before it is saved, and I use it when
            answering.
          </p>

          {state.additions.length > 0 && (
            <ul className="mt-3 space-y-2">
              {state.additions.map((a) => (
                <li key={a.id} className="flex items-start gap-2 text-sm border border-[#eee5d8] bg-[#fdfbf8] p-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-gray-500">
                      {day(a.at)}
                      {a.sourceName ? ` · ${a.sourceName}` : ""}
                    </span>
                    <span className="block break-words text-gray-900">{a.text.length > 220 ? `${a.text.slice(0, 220)}…` : a.text}</span>
                  </span>
                  <button onClick={() => removeAddition(a.id)} aria-label="Remove this" className="p-1 text-gray-500 hover:text-red-700">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {draft ? (
            <div className="mt-3 border border-[#d4c5b0] p-3">
              <p className="text-sm font-semibold text-gray-900">
                {draft.kind === "document" ? `Read from ${draft.sourceName || "your file"}. Check it, then save.` : "Your note"}
              </p>
              <textarea
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                rows={6}
                maxLength={20000}
                aria-label="Text to save"
                className="mt-2 w-full border border-gray-300 p-2 text-sm"
              />
              <div className="mt-2 flex gap-3">
                <button onClick={saveDraft} disabled={savingDraft || draft.text.trim().length < 3} className="bg-[#8b2500] hover:bg-[#6d1d00] disabled:opacity-50 text-white font-semibold px-4 py-2 text-sm">
                  Save to my case
                </button>
                <button onClick={() => setDraft(null)} className="text-sm text-gray-700 underline">
                  Discard
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <button onClick={() => setDraft({ kind: "note", text: "" })} className="inline-flex items-center gap-1.5 border border-gray-300 hover:border-[#8b2500] px-3 py-2 text-sm font-semibold text-gray-900">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Type a note
              </button>
              <UnifiedFileUpload
                onLabsExtracted={(labs, fileName) =>
                  setDraft({ kind: "document", sourceName: fileName, text: labs.map((l) => `${l.testName}: ${l.value}${l.unit ? ` ${l.unit}` : ""}`).join("\n") })
                }
                onPhotoExtracted={(p) => setDraft({ kind: "document", sourceName: p.fileName, text: `${p.bodyPart ? `${p.bodyPart}: ` : ""}${p.description}` })}
                onDocumentExtracted={(d) => setDraft({ kind: "document", sourceName: d.fileName, text: d.extractedText })}
              />
            </div>
          )}

          {state.additions.length > 0 && (
            <div className="mt-4 pt-4 border-t border-[#eee5d8]">
              <button onClick={updateAnalysis} disabled={updating} className="w-full bg-[#1a1a1a] hover:bg-black disabled:opacity-60 text-white font-semibold px-4 py-2.5 text-sm">
                {updating ? "Preparing…" : "Update my analysis with this"}
              </button>
              <p className="mt-2 text-xs text-gray-600">
                Runs a new analysis on your original answers plus what you added. You review what was read first. It
                takes about five minutes and your earlier report is kept.
              </p>
            </div>
          )}
        </section>

        {state.report.urgentSigns.length > 0 && (
          <section className="border border-red-200 bg-red-50 p-4 text-sm text-gray-900" aria-label="Urgent signs">
            <p className="font-semibold">Seek urgent care for</p>
            <ul className="mt-1 list-disc pl-5 space-y-1">
              {state.report.urgentSigns.slice(0, 5).map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  )
}

export default function AssistantPage() {
  return (
    <Layout>
      <Suspense fallback={null}>
        <AssistantInner />
      </Suspense>
    </Layout>
  )
}
