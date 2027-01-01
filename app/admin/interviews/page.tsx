"use client"

/**
 * Admin: interviews. A list of the newest interviews, finished or abandoned,
 * and for any one of them what was written, asked and answered, what each AI
 * specialist was considering, and the history that was handed to the analysis.
 */
import { useEffect, useState } from "react"
import Link from "next/link"
import { aiSpecialistName } from "@/lib/interview/labels"
import type { InterviewRecord } from "@/lib/interview/types"

interface Row {
  id: string
  createdAt: string
  status: string
  door: string
  ip: string | null
  age: string | null
  sex: string | null
  openingChars: number
  panel: string[]
  rounds: number
  asked: number
  answered: number
  documents: number
  urgent: string[]
  panelError: string | null
}

const PASSWORD_KEY = "adminRunsPassword"
const when = (iso: string) => new Date(iso).toLocaleString()

export default function AdminInterviewsPage() {
  const [rows, setRows] = useState<Row[]>([])
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [password, setPassword] = useState("")
  const [needsAuth, setNeedsAuth] = useState(false)
  const [open, setOpen] = useState<{ interview: InterviewRecord; history: string } | null>(null)

  async function get(path: string, pw: string) {
    const res = await fetch(path, { headers: pw ? { "x-admin-password": pw } : {} })
    if (res.status === 401 || res.status === 403) {
      setNeedsAuth(true)
      return null
    }
    if (!res.ok) {
      setError(`Server returned ${res.status}`)
      return null
    }
    setNeedsAuth(false)
    if (pw) sessionStorage.setItem(PASSWORD_KEY, pw)
    return res.json()
  }

  async function load(pw: string) {
    setError(null)
    const data = await get("/api/admin/interviews?limit=100", pw)
    if (!data) return
    setRows(data.interviews || [])
    setTotal(data.total || 0)
  }

  useEffect(() => {
    const cached = sessionStorage.getItem(PASSWORD_KEY) || ""
    setPassword(cached)
    void load(cached)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function view(id: string) {
    const data = await get(`/api/admin/interviews?id=${encodeURIComponent(id)}`, password)
    if (data) setOpen(data)
  }

  if (needsAuth) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void load(password)
          }}
          className="bg-white border border-gray-200 p-6 w-full max-w-sm space-y-3"
        >
          <h1 className="text-lg font-bold text-gray-900">Admin password</h1>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full border border-gray-300 px-3 py-2" aria-label="Admin password" />
          <button type="submit" className="w-full bg-[#8b2500] text-white font-semibold px-4 py-2">
            Continue
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <Link href="/admin" className="inline-block text-sm text-[#8b2500] hover:underline mb-4">
          ← Admin
        </Link>
        <h1 className="text-2xl font-bold text-gray-900">Interviews</h1>
        <p className="text-sm text-gray-600 mt-1 mb-6">
          {total} kept (90 days, including abandoned ones) · showing newest {rows.length}
        </p>
        {error && <p className="text-sm text-red-700 mb-4">{error}</p>}

        <div className="bg-white border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm min-w-[860px]">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-600">
              <tr>
                <th className="px-3 py-2">Started</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Way in</th>
                <th className="px-3 py-2">Who</th>
                <th className="px-3 py-2">AI specialists</th>
                <th className="px-3 py-2 text-right">Answered</th>
                <th className="px-3 py-2 text-right">Docs</th>
                <th className="px-3 py-2">Flags</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-gray-100 hover:bg-gray-50 cursor-pointer" onClick={() => void view(r.id)}>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {when(r.createdAt)}
                    <span className="block text-xs text-gray-500 font-mono">{r.ip || "—"}</span>
                  </td>
                  <td className="px-3 py-2">{r.status === "finished" ? "Finished" : r.rounds ? `Stopped in round ${r.rounds}` : r.panel.length ? "Stopped before round 1" : "Stopped at the opening questions"}</td>
                  <td className="px-3 py-2">{r.door === "documents" ? "Documents" : `Story (${r.openingChars} chars)`}</td>
                  <td className="px-3 py-2">{r.age ? `${r.age}, ${r.sex}` : "—"}</td>
                  <td className="px-3 py-2 text-gray-700">{r.panel.join(", ") || "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.answered} of {r.asked}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.documents}</td>
                  <td className="px-3 py-2 text-xs text-[#8b2500]">{[...r.urgent.map((u) => `urgent: ${u.replace(/_/g, " ")}`), r.panelError ? "default panel used" : ""].filter(Boolean).join(" · ")}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-gray-500">
                    No interviews yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {open && (
          <div className="fixed inset-0 z-50 bg-black/40 flex justify-end" onClick={(e) => e.target === e.currentTarget && setOpen(null)}>
            <div className="bg-white w-full max-w-3xl h-full overflow-y-auto p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-gray-900">Interview {open.interview.id}</h2>
                  <p className="text-sm text-gray-600">
                    {when(open.interview.createdAt)} · {open.interview.status}
                    {open.interview.panelError ? ` · default panel used: ${open.interview.panelError}` : ""}
                  </p>
                </div>
                <button onClick={() => setOpen(null)} className="text-sm text-[#8b2500] underline">
                  Close
                </button>
              </div>
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">In their own words</h3>
                <p className="text-sm text-gray-900 whitespace-pre-wrap">{open.interview.opening || "(nothing written)"}</p>
                <p className="text-sm text-gray-600 mt-1">
                  {open.interview.openingAnswers.age ? `${open.interview.openingAnswers.age} ${open.interview.openingAnswers.ageUnit ?? "years"}, ${open.interview.openingAnswers.sex}` : "age and sex not given"}
                  {open.interview.openingAnswers.onset ? ` · began ${open.interview.openingAnswers.onset}` : ""}
                  {open.interview.openingAnswers.tailored ? ` · ${open.interview.openingAnswers.tailored.question} → ${open.interview.openingAnswers.tailored.answer}` : ""}
                </p>
              </section>
              {open.interview.rounds.map((round) => (
                <section key={round.round}>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
                    Round {round.round} · {(round.durationMs / 1000).toFixed(1)} s
                  </h3>
                  <ul className="text-sm space-y-1 mb-3">
                    {round.turns.map((t) => (
                      <li key={t.by} className="text-gray-700">
                        <span className="font-semibold text-gray-900">{aiSpecialistName(t.by)}</span>
                        {t.error ? ` — failed: ${t.error}` : ` — considering ${t.leading.map((l) => `${l.name} ${l.likelihood}%`).join("; ") || "nothing in its field"}${t.enough ? " · has enough" : ""}${t.wantsDocument ? ` · wants: ${t.wantsDocument}` : ""}`}
                      </li>
                    ))}
                  </ul>
                  <ol className="text-sm space-y-2 list-decimal pl-5">
                    {round.asked.map((q) => {
                      const a = round.answers.find((x) => x.qid === q.id)
                      return (
                        <li key={q.id}>
                          <span className="text-gray-500">({aiSpecialistName(q.by)})</span> {q.text}
                          <span className="block text-gray-900 font-medium">
                            {a ? [a.value === "choice" ? a.choice : a.value === "text" ? "" : a.value === "unsure" ? "Not sure" : a.value === "yes" ? "Yes" : "No", a.text].filter(Boolean).join(" — ") : "not answered"}
                          </span>
                          {q.separates && <span className="block text-xs text-gray-500">Tells apart: {q.separates}</span>}
                        </li>
                      )
                    })}
                  </ol>
                </section>
              ))}
              {open.interview.documents.length > 0 && (
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Documents</h3>
                  <ul className="text-sm text-gray-700 list-disc pl-5">
                    {open.interview.documents.map((d, i) => (
                      <li key={i}>
                        {d.name}: {d.labs?.length ? `${d.labs.length} lab values` : ""} {d.text ? `${d.text.length} characters of text` : ""}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">History handed to the analysis</h3>
                <pre className="text-xs text-gray-800 whitespace-pre-wrap bg-gray-50 border border-gray-200 p-3">{open.history}</pre>
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
