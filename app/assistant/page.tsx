"use client"

/**
 * Questions about a saved report. Laid out like a chat application (owner,
 * 2027-01-01): the conversations about the report are listed on the left, the
 * open one fills the rest, the box for the next question stays at the bottom,
 * and "Back to your report" is fixed at the top left. Nothing sits to the
 * right of the conversation. Adding a new result or document, which the site
 * says can be done here, opens from a button under the question box.
 */
import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, ArrowUpRight, Loader2, Menu, Plus, Send, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react"
import { Layout } from "@/components/layout"
import { SaveCard } from "@/components/account/save-card"
import { UnifiedFileUpload } from "@/components/unified-file-upload"
import { currentRunId, getMe, openSavedReport, saveCurrentRun, type Me } from "@/lib/accounts/client"
import { listConversations, messagesOf } from "@/lib/assistant/conversations"
import { startUpdate } from "@/lib/assistant/home-client"
import type { Addition, AssistantMessage, ConversationSummary, Statement } from "@/lib/types/assistant"

interface CaseState {
  report: { id: string; createdAt: string; ranking: { name: string; score: number }[] }
  messages: AssistantMessage[]
  /** What the person added after the report: a note, or the text read from a document. */
  additions: Addition[]
  /** What moved since the report before this one, when there is one. */
  changes: null | { previousCreatedAt: string; rows: { name: string; previousRank: number | null }[]; dropped: string[] }
}

const newConversationId = () => `c_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })
const shortDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" })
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
  // What the address asked for when the page opened. Read once: the address is rewritten as conversations are opened.
  const arrived = useRef({ run: params.get("run"), conversation: params.get("c"), about: params.get("about"), add: params.get("add") === "1" })
  const [me, setMe] = useState<Me | null>(null)
  const [runId, setRunId] = useState<string | null>(null)
  const [state, setState] = useState<CaseState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  /** The open conversation. An id with no messages yet is a new conversation. */
  const [active, setActive] = useState<string | null>(null)
  /** Conversations about the person's other reports, for the list. */
  const [elsewhere, setElsewhere] = useState<Record<string, ConversationSummary[]>>({})
  const [question, setQuestion] = useState("")
  const [about, setAbout] = useState<string | null>(arrived.current.about)
  const [asking, setAsking] = useState(false)
  const [status, setStatus] = useState("")
  const [askError, setAskError] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const [leaving, setLeaving] = useState(false)
  // "Add a new result or document" on the Home page opens this page with the dialog already open.
  const [adding, setAdding] = useState(arrived.current.add)
  const [draft, setDraft] = useState<{ kind: "note" | "document"; text: string; sourceName?: string } | null>(null)
  const [savingDraft, setSavingDraft] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  /** Which conversation to open once a report has loaded: an id, "new", or null for the most recent. */
  const wanted = useRef<string | null>(arrived.current.about ? "new" : arrived.current.conversation)

  // Who is here, and which report are we talking about?
  const resolve = useCallback(async () => {
    const m = await getMe()
    setMe(m)
    if (!m.signedIn || !m.account) return
    let account = m.account
    const want = arrived.current.run || currentRunId()
    // A report this browser is showing but the account does not hold yet: save it first.
    if (want && !account.runs.some((r) => r.id === want)) account = (await saveCurrentRun()) || account
    const id = (want && account.runs.some((r) => r.id === want) ? want : account.runs[0]?.id) || null
    setMe({ signedIn: true, account })
    setRunId(id)
    if (account.runs.length > 1) {
      fetch("/api/assistant", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d?.reports && setElsewhere(Object.fromEntries(d.reports.map((r: { runId: string; conversations: ConversationSummary[] }) => [r.runId, r.conversations]))))
        .catch(() => {})
    }
  }, [])
  useEffect(() => {
    resolve()
  }, [resolve])

  /** Loads a report's conversations. `choose` also opens one: the one asked for, else the most recent, else a new one. */
  const load = useCallback(async (id: string, choose: boolean) => {
    setLoadError(null)
    const res = await fetch(`/api/assistant/${encodeURIComponent(id)}`, { cache: "no-store" })
    if (res.status !== 200) return setLoadError("That report could not be loaded.")
    const data = (await res.json()) as CaseState
    setState(data)
    if (!choose) return
    const list = listConversations(data.messages)
    const want = wanted.current
    wanted.current = null
    setActive(want && want !== "new" && list.some((c) => c.id === want) ? want : want === "new" ? newConversationId() : (list[0]?.id ?? newConversationId()))
  }, [])
  useEffect(() => {
    if (runId) load(runId, true)
  }, [runId, load])

  const shown = state && active ? messagesOf(state.messages, active) : []
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" })
  }, [shown.length, status, active])
  // The address names the open conversation, so the browser's Back button and a reload return to it.
  useEffect(() => {
    if (!runId || !active) return
    const saved = shown.length > 0
    window.history.replaceState(null, "", `/assistant?run=${encodeURIComponent(runId)}${saved ? `&c=${encodeURIComponent(active)}` : ""}`)
  }, [runId, active, shown.length])

  /** Opens a conversation, or with no id starts a new one, about the given report. */
  function open(run: string, conversation: string | null) {
    setMenu(false)
    setAskError(null)
    setAbout(null)
    setQuestion("")
    if (run === runId) {
      setActive(conversation ?? newConversationId())
      document.getElementById("assistant-question")?.focus()
      return
    }
    wanted.current = conversation ?? "new"
    setState(null)
    setActive(null)
    setRunId(run)
  }

  async function ask(text: string, attached: string | null) {
    if (!runId || !active || asking || text.trim().length < 2) return
    const conversation = active
    setAsking(true)
    setAskError(null)
    setStatus("Reading your question…")
    setState((s) => (s ? { ...s, messages: [...s.messages, { id: `tmp_${Date.now()}`, role: "user", at: new Date().toISOString(), conversationId: conversation, text, ...(attached ? { about: attached } : {}) }] } : s))
    setQuestion("")
    setAbout(null)
    try {
      const res = await post(`/api/assistant/${encodeURIComponent(runId)}/ask`, { question: text, conversation, ...(attached ? { about: attached } : {}) })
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
            setState((s) => (s ? { ...s, messages: [...s.messages, { ...evt.message, conversationId: conversation }] } : s))
            done = true
          }
          if (evt.type === "error") throw new Error(evt.error)
        }
      }
      // The connection can drop on a phone; the answer is saved either way, so reload the conversation.
      if (!done) await load(runId, false)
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
    setUpdateError(null)
    const result = await startUpdate(runId)
    // The fuller history is checked on "What we understood" before anything runs.
    if ("next" in result) return router.push(result.next)
    setUpdating(false)
    setUpdateError(result.error === "limit" ? "You have used all five updates of your analysis. What you add is still kept in your record, and you can ask about it here." : "Your analysis could not be updated. Please try again.")
  }

  async function backToReport() {
    if (!runId || leaving) return
    setLeaving(true)
    if (await openSavedReport(runId)) return router.push("/results/analysis")
    // The report could not be reopened here: "My reports" lists it.
    router.push("/account")
  }

  // ---- not signed in: the assistant needs somewhere to keep the conversation ----
  if (me && !me.signedIn) {
    return (
      <Layout>
        <div className="max-w-lg mx-auto px-4 py-10 sm:py-14">
          <SaveCard
            source="results"
            heading="Create a free login to ask about your report"
            intro={
              <>
                <p>
                  The assistant answers from your own report and from named sources it looks up. It needs a login so your
                  report and your conversations are kept and you can come back to them.
                </p>
                <p className="text-sm text-gray-600">Email and password only. You can download or delete everything at any time.</p>
              </>
            }
            onDone={() => resolve()}
          />
        </div>
      </Layout>
    )
  }
  if (!me || (runId && (!state || !active) && !loadError)) {
    return (
      <Layout>
        <div className="py-24 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#8b2500]" aria-label="Loading" />
        </div>
      </Layout>
    )
  }
  if (!runId || !state || !active) {
    return (
      <Layout>
        <div className="max-w-lg mx-auto px-4 py-14 text-center">
          <h1 className="font-serif text-2xl font-bold text-gray-900">No report to ask about yet</h1>
          <p className="mt-2 text-gray-700">{loadError || "Run an analysis first. The assistant answers questions about your report."}</p>
          <Link href="/start" className="mt-5 inline-block bg-[#8b2500] hover:bg-[#6d1d00] text-white font-semibold px-5 py-3">
            Start an analysis
          </Link>
        </div>
      </Layout>
    )
  }

  const top = state.report.ranking[0]?.name
  const starters = [
    top ? `Why is ${top} first on my list?` : "Why is the first condition at the top of my list?",
    "Which test should I ask my doctor about first, and why?",
    top ? `What is known about the outlook for ${top}?` : "What is known about the outlook?",
  ]
  const runs = me.account?.runs || []
  const here = listConversations(state.messages)
  const fresh = shown.length === 0

  // The list on the left: conversations about this report, and about any other report the person has.
  const list = (
    <nav aria-label="Your conversations" className="flex min-h-0 flex-1 flex-col">
      <div className="p-3">
        <button
          type="button"
          onClick={() => open(runId, null)}
          aria-current={fresh ? "true" : undefined}
          className="flex w-full items-center gap-2 border border-[#8b2500] bg-white px-3 py-2.5 text-sm font-semibold text-[#8b2500] hover:bg-[#faf1ea] aria-[current=true]:bg-[#8b2500] aria-[current=true]:text-white"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New conversation
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {runs.map((r) => {
          const conversations = r.id === runId ? here : (elsewhere[r.id] ?? [])
          return (
            <section key={r.id} className="mb-4">
              {runs.length > 1 ? (
                <button type="button" onClick={() => r.id !== runId && open(r.id, null)} className="mb-1 block w-full px-1 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 hover:text-[#8b2500]">
                  Report of {day(r.createdAt)}
                  {r.id === runId ? " · open now" : ""}
                </button>
              ) : (
                <p className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500">Your conversations</p>
              )}
              {conversations.length === 0 ? (
                <p className="px-1 text-sm text-gray-500">{r.id === runId ? "None yet. Each question you start is kept here." : "No conversations about this report."}</p>
              ) : (
                <ul className="space-y-0.5">
                  {conversations.map((c) => {
                    const current = r.id === runId && c.id === active
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          data-conversation={c.id}
                          onClick={() => open(r.id, c.id)}
                          aria-current={current ? "true" : undefined}
                          className="block w-full border-l-2 border-transparent px-2.5 py-2 text-left hover:bg-white aria-[current=true]:border-[#8b2500] aria-[current=true]:bg-white"
                        >
                          <span className="line-clamp-2 break-words text-sm text-gray-900">{c.title}</span>
                          <span className="block text-xs text-gray-500">
                            {shortDay(c.updatedAt)} · {c.questions} question{c.questions === 1 ? "" : "s"}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )
        })}
      </div>
      <div className="border-t border-[#d4c5b0] p-3 text-sm">
        <Link href={`/home?run=${encodeURIComponent(runId)}`} data-home-link className="font-semibold text-[#8b2500] underline underline-offset-2">
          Your Home
        </Link>
        <span className="text-gray-400"> · </span>
        <Link href="/account" className="text-gray-700 underline underline-offset-2">
          My reports and data
        </Link>
      </div>
    </nav>
  )

  return (
    <div className="flex h-[100dvh] flex-col bg-[#f5f0eb]">
      <header className="flex shrink-0 items-center gap-3 border-b border-[#d4c5b0] bg-white px-3 py-2.5 sm:px-4">
        <button
          type="button"
          onClick={backToReport}
          disabled={leaving}
          data-back-to-report
          className="inline-flex shrink-0 items-center gap-2 bg-[#8b2500] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#6d1d00] disabled:opacity-70"
        >
          {leaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowLeft className="h-4 w-4" aria-hidden="true" />}
          Back to your report
        </button>
        <p className="min-w-0 flex-1 truncate text-sm text-gray-600">
          <span className="hidden sm:inline">Report of {day(state.report.createdAt)}</span>
        </p>
        <button type="button" onClick={() => setMenu(true)} className="inline-flex shrink-0 items-center gap-1.5 border border-[#d4c5b0] px-3 py-2 text-sm font-semibold text-gray-900 lg:hidden">
          <Menu className="h-4 w-4" aria-hidden="true" />
          Conversations
        </button>
        <Link href="/" className="hidden shrink-0 font-serif text-xl font-bold text-[#8b2500] lg:block">
          SecondLook
        </Link>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-72 shrink-0 flex-col border-r border-[#d4c5b0] bg-[#faf6f0] lg:flex">{list}</aside>
        {menu && (
          <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Conversations">
            <div className="flex w-[84%] max-w-xs flex-col bg-[#faf6f0] shadow-xl">
              <div className="flex items-center justify-between border-b border-[#d4c5b0] px-3 py-2.5">
                <p className="font-serif text-lg text-gray-900">Conversations</p>
                <button type="button" onClick={() => setMenu(false)} aria-label="Hide the list" className="p-2">
                  <X className="h-5 w-5" />
                </button>
              </div>
              {list}
            </div>
            <button type="button" aria-label="Hide the list" className="flex-1 bg-[rgba(40,30,20,0.4)]" onClick={() => setMenu(false)} />
          </div>
        )}

        <main id="main-content" className="flex min-w-0 flex-1 flex-col" aria-label="Conversation">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:py-8">
              {fresh && (
                <>
                  <div>
                    <h1 className="font-serif text-3xl font-bold text-gray-900">Ask your AI specialists</h1>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-700">
                      Ask anything about your report{top ? `, which puts ${top} first` : ""}. Each answer is drawn from your report and from
                      sources looked up for your question, and says which is which. Where the sources do not settle something, the answer
                      says it is not established. This cannot diagnose or replace your doctor.
                    </p>
                  </div>
                  {!about && (
                    <div className="border border-[#d4c5b0] bg-white p-4 sm:p-5">
                      <p className="mb-2 text-sm font-semibold text-gray-900">Some places to start</p>
                      <div className="flex flex-col items-start gap-2">
                        {starters.map((s) => (
                          <button key={s} onClick={() => ask(s, null)} disabled={asking} className="text-left text-[#8b2500] underline underline-offset-2 hover:text-[#6d1d00]">
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {state.changes && (
                    <div className="border border-[#d4c5b0] bg-white p-4 sm:p-5">
                      <p className="text-sm font-semibold text-gray-900">What moved since your report of {day(state.changes.previousCreatedAt)}</p>
                      <ul className="mt-2 space-y-1.5 text-sm">
                        {state.changes.rows.slice(0, 5).map((r, i) => (
                          <li key={r.name} className="flex gap-2">
                            <span className="tabular-nums text-gray-500">{i + 1}.</span>
                            <span className="min-w-0 break-words">
                              {r.name}{" "}
                              <span className="text-gray-600">
                                {r.previousRank === null ? "(not on the earlier list under this name)" : r.previousRank === i + 1 ? "(same place)" : `(was ${r.previousRank})`}
                              </span>
                            </span>
                          </li>
                        ))}
                      </ul>
                      {state.changes.dropped.length > 0 && <p className="mt-2 text-sm text-gray-600">No longer near the top: {state.changes.dropped.join("; ")}.</p>}
                    </div>
                  )}
                </>
              )}
              {shown.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="ml-auto max-w-[85%] bg-[#8b2500] px-4 py-3 text-white">
                    {m.about && <p className="mb-1 text-xs opacity-80">About: {m.about}</p>}
                    <p className="whitespace-pre-wrap break-words">{m.text}</p>
                  </div>
                ) : m.error ? (
                  <p key={m.id} className="text-sm italic text-gray-600">That answer could not be completed.</p>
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
          </div>

          <div className="shrink-0 border-t border-[#d4c5b0] bg-[#f5f0eb] px-4 pb-3 pt-3">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                ask(question, about)
              }}
              className="mx-auto max-w-3xl border border-[#d4c5b0] bg-white p-3 focus-within:ring-2 focus-within:ring-[#8b2500]"
            >
              {about && (
                <p className="mb-2 inline-flex items-center gap-2 border border-[#e5d9c8] bg-[#faf6f0] px-2.5 py-1 text-xs text-gray-800">
                  About: {about}
                  <button type="button" onClick={() => setAbout(null)} aria-label="Remove">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </p>
              )}
              <label htmlFor="assistant-question" className="sr-only">
                Your question
              </label>
              <div className="flex items-end gap-3">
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
                  placeholder={about ? "What would you like to know about this?" : fresh ? "Ask a question about your report" : "Ask a follow-up question"}
                  className="min-w-0 flex-1 resize-none border-0 text-base text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-0"
                />
                <button
                  type="submit"
                  disabled={asking || question.trim().length < 2}
                  className="inline-flex shrink-0 items-center gap-2 bg-[#8b2500] px-4 py-2 text-sm font-semibold text-white hover:bg-[#6d1d00] disabled:opacity-50"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Ask
                </button>
              </div>
            </form>
            <div className="mx-auto mt-2 flex max-w-3xl flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 text-sm font-semibold text-[#8b2500] underline underline-offset-2 hover:text-[#6d1d00]">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add a new result or document{state.additions.length ? ` (${state.additions.length} added)` : ""}
              </button>
              <p className="text-xs text-gray-500">Answers take about 20 seconds. In an emergency, call your local emergency number.</p>
            </div>
          </div>
        </main>
      </div>

      {adding && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(40,30,20,0.4)] sm:items-center" role="dialog" aria-modal="true" aria-label="Add new information" onClick={(e) => e.target === e.currentTarget && setAdding(false)}>
          <div className="max-h-[90dvh] w-full max-w-xl overflow-y-auto border-t-2 border-[#8b2500] bg-white p-4 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-serif text-xl text-gray-900">Add new information</h2>
              <button type="button" onClick={() => setAdding(false)} aria-label="Back to the conversation" className="-mr-2 -mt-1 p-2">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-sm text-gray-700">A new test result, a letter, or something that changed. You check it before it is saved, and it is used when your questions are answered.</p>

            {state.additions.length > 0 && (
              <ul className="mt-3 space-y-2">
                {state.additions.map((a) => (
                  <li key={a.id} className="flex items-start gap-2 border border-[#eee5d8] bg-[#fdfbf8] p-2.5 text-sm">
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
                <p className="text-sm font-semibold text-gray-900">{draft.kind === "document" ? `Read from ${draft.sourceName || "your file"}. Check it, then save.` : "Your note"}</p>
                <textarea value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} rows={6} maxLength={20000} aria-label="Text to save" className="mt-2 w-full border border-gray-300 p-2 text-sm" />
                <div className="mt-2 flex gap-3">
                  <button onClick={saveDraft} disabled={savingDraft || draft.text.trim().length < 3} className="bg-[#8b2500] px-4 py-2 text-sm font-semibold text-white hover:bg-[#6d1d00] disabled:opacity-50">
                    Save to my case
                  </button>
                  <button onClick={() => setDraft(null)} className="text-sm text-gray-700 underline">
                    Discard
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <button onClick={() => setDraft({ kind: "note", text: "" })} className="inline-flex items-center gap-1.5 border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-900 hover:border-[#8b2500]">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Type a note
                </button>
                <UnifiedFileUpload
                  onLabsExtracted={(labs, fileName) => setDraft({ kind: "document", sourceName: fileName, text: labs.map((l) => `${l.testName}: ${l.value}${l.unit ? ` ${l.unit}` : ""}`).join("\n") })}
                  onPhotoExtracted={(p) => setDraft({ kind: "document", sourceName: p.fileName, text: `${p.bodyPart ? `${p.bodyPart}: ` : ""}${p.description}` })}
                  onDocumentExtracted={(d) => setDraft({ kind: "document", sourceName: d.fileName, text: d.extractedText })}
                />
              </div>
            )}

            {state.additions.length > 0 && (
              <div className="mt-4 border-t border-[#eee5d8] pt-4">
                <button onClick={updateAnalysis} disabled={updating} className="w-full bg-[#1a1a1a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-black disabled:opacity-60">
                  {updating ? "Preparing…" : "Update my analysis with this"}
                </button>
                {updateError && (
                  <p role="alert" className="mt-2 text-sm text-red-700">
                    {updateError}
                  </p>
                )}
                <p className="mt-2 text-xs text-gray-600">Runs a new analysis on your original answers plus what you added, including your answers to more questions. You review what was read first. It takes about six minutes and your earlier report is kept. An account can update its analysis five times; an update is used when the new report is ready.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default function AssistantPage() {
  return (
    <Suspense fallback={null}>
      <AssistantInner />
    </Suspense>
  )
}
