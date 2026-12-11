"use client"

import { useEffect, useMemo, useState } from "react"
import type { SessionRecord } from "@/lib/admin/sessions"
import type { AiFetchSummary } from "@/lib/admin/ai-agents"
import { sessionSource, sourceGroup } from "@/lib/admin/visit-source"

/**
 * Two tables for /admin/sessions: how far visits from each source got, and
 * which pages AI assistants and crawlers fetched. The first is worked out
 * from the visit records already on the page; the second comes from the
 * counters middleware.ts keeps (lib/admin/ai-fetch-store.ts).
 */
export function TrafficPanels({ records, password }: { records: SessionRecord[]; password: string }) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-6">
      <SourceFunnel records={records} />
      <AiFetches password={password} />
    </div>
  )
}

function Panel({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-gray-200 p-4 min-w-0">
      <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
      <p className="mt-1 mb-3 text-xs text-gray-500 leading-relaxed">{note}</p>
      {children}
    </section>
  )
}

const th = "px-2 py-1.5 font-semibold text-[11px] uppercase tracking-wider text-gray-600"
const td = "px-2 py-1.5 tabular-nums text-gray-800"

function SourceFunnel({ records }: { records: SessionRecord[] }) {
  const rows = useMemo(() => {
    const host = typeof window === "undefined" ? null : window.location.host
    const by = new Map<string, { source: string; visits: number; started: number; submitted: number; shown: number }>()
    for (const r of records) {
      if (r.form?.mode === "test") continue
      const source = sourceGroup(sessionSource(r, host))
      const row = by.get(source) || { source, visits: 0, started: 0, submitted: 0, shown: 0 }
      row.visits++
      if (r.furthestStep >= 1) row.started++
      if (r.furthestStep >= 7) row.submitted++
      if (r.furthestStep >= 8) row.shown++
      by.set(source, row)
    }
    return [...by.values()].sort((a, b) => b.shown - a.shown || b.started - a.started || b.visits - a.visits)
  }, [records])

  return (
    <Panel
      title="Visits by source"
      note="From the visit records loaded on this page (kept 30 days), test visits left out. Direct means no referring site was recorded; most direct visits that open nothing are automated."
    >
      {rows.length === 0 ? (
        <p className="text-xs text-gray-500">No visits yet.</p>
      ) : (
        <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 border-b border-gray-200 sticky top-0">
              <tr className="text-left">
                <th className={th}>Source</th>
                <th className={`${th} text-right`}>Visits</th>
                <th className={`${th} text-right`}>Opened step 1</th>
                <th className={`${th} text-right`}>Submitted</th>
                <th className={`${th} text-right`}>Report shown</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.source} className="border-b border-gray-100">
                  <td className="px-2 py-1.5 text-gray-800 max-w-[220px] truncate" title={r.source}>{r.source}</td>
                  <td className={`${td} text-right`}>{r.visits}</td>
                  <td className={`${td} text-right`}>{r.started}</td>
                  <td className={`${td} text-right`}>{r.submitted}</td>
                  <td className={`${td} text-right font-semibold`}>{r.shown}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

const KIND_LABEL: Record<string, string> = {
  assistant: "Assistant, for a live question",
  "ai-search": "AI search index",
  "ai-training": "AI training crawler",
  "search-engine": "Search engine",
}

function AiFetches({ password }: { password: string }) {
  const [data, setData] = useState<AiFetchSummary | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch("/api/admin/ai-fetches", { headers: password ? { "x-admin-password": password } : {} })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((json) => { if (!cancelled) setData(json) })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [password])

  return (
    <Panel
      title="Pages fetched by AI assistants and crawlers"
      note="Last 30 days, counted since 11 December 2026. An assistant fetch means a person asked the assistant something and it opened the page to answer. The reader's name is whatever it says it is; nothing checks it."
    >
      {failed ? (
        <p className="text-xs text-red-700">Could not load the counts.</p>
      ) : !data ? (
        <p className="text-xs text-gray-500">Loading…</p>
      ) : data.agents.length === 0 ? (
        <p className="text-xs text-gray-500">Nothing counted yet.</p>
      ) : (
        <div className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr className="text-left">
                  <th className={th}>Reader</th>
                  <th className={th}>What it is</th>
                  <th className={`${th} text-right`}>Fetches</th>
                  <th className={`${th} text-right`}>Last seen</th>
                </tr>
              </thead>
              <tbody>
                {data.agents.map((a) => (
                  <tr key={a.name} className="border-b border-gray-100">
                    <td className="px-2 py-1.5 text-gray-800 font-mono text-[11px]">{a.name}</td>
                    <td className="px-2 py-1.5 text-gray-600">{KIND_LABEL[a.kind] || a.kind}</td>
                    <td className={`${td} text-right`}>{a.fetches}</td>
                    <td className={`${td} text-right`}>{a.lastDay}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 sticky top-0">
                <tr className="text-left">
                  <th className={th}>Page</th>
                  <th className={`${th} text-right`}>Assistant</th>
                  <th className={`${th} text-right`}>AI search</th>
                  <th className={`${th} text-right`}>Training</th>
                  <th className={`${th} text-right`}>Search engine</th>
                </tr>
              </thead>
              <tbody>
                {data.pages.slice(0, 60).map((p) => (
                  <tr key={p.path} className="border-b border-gray-100">
                    <td className="px-2 py-1.5 text-gray-800 max-w-[260px] truncate" title={p.path}>{p.path}</td>
                    <td className={`${td} text-right font-semibold`}>{p.assistant || ""}</td>
                    <td className={`${td} text-right`}>{p.aiSearch || ""}</td>
                    <td className={`${td} text-right`}>{p.aiTraining || ""}</td>
                    <td className={`${td} text-right`}>{p.searchEngine || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Panel>
  )
}
