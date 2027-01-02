"use client"

import { useEffect, useState } from "react"
import Link from "next/link"

type Report = {
  statDays: number
  totals: Record<string, number>
  cohorts: { week: string; created: number; due1: number; ret1: number; due7: number; ret7: number; due30: number; ret30: number }[]
  accounts: { id: string; email: string; createdAt: string; lastSeenAt: string; reports: number; daysActive: number }[]
}

const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "–")
const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
const th = "text-left text-xs font-semibold uppercase tracking-wide text-gray-500 px-3 py-2"
const td = "px-3 py-2 text-sm text-gray-900 border-t border-[#e5ddd3] align-top"

export default function AdminAccountsPage() {
  const [data, setData] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/admin/accounts", { cache: "no-store" })
      .then(async (r) => (r.ok ? setData(await r.json()) : setError(`Could not load (${r.status})`)))
      .catch(() => setError("Could not load"))
  }, [])

  const t = data?.totals || {}
  const offered = t.card_shown || 0
  const reachedResult = (t.gate_shown || 0) + 0
  const funnel: [string, number, string][] = data
    ? [
        ["Started an analysis without a login", offered, "Visitors without a login who reached the waiting screen"],
        ["Shown \"Your result is ready\"", reachedResult, "Where the login is offered, once the analysis has finished"],
        ["Created a login at that step", t.signup || 0, `${pct(t.signup || 0, reachedResult)} of those shown the step`],
        ["Chose \"See result without saving\"", t.skipped || 0, `${pct(t.skipped || 0, reachedResult)} of those shown that step`],
        ["Created a login later, from a results page", t.signup_after_result || 0, `${pct(t.signup_after_result || 0, t.skipped || 0)} of those who skipped`],
        ["Signed in to an existing login", t.signin || 0, ""],
        ["Came back on a later day (signed in)", t.return_visit || 0, "Counted once per account per day"],
        ["Reopened a saved report", t.report_reopened || 0, ""],
        ["Asked for a password reset", t.reset_requested || 0, ""],
        ["Downloaded their data", t.export || 0, ""],
        ["Deleted their account", t.account_deleted || 0, "Includes accounts removed for inactivity"],
      ]
    : []

  return (
    <div className="min-h-screen bg-[#f5f0eb]">
      <div className="max-w-5xl mx-auto px-4 py-8">
        <Link href="/admin" className="inline-block text-sm text-[#8b2500] hover:underline mb-4">
          ← Admin
        </Link>
        <h1 className="font-serif text-3xl font-bold text-gray-900">Accounts</h1>
        <p className="mt-1 text-sm text-gray-600">
          Does the login step cost us people, and do people come back? Counts exclude browsers with tracking muted.
        </p>
        {error && <p className="mt-4 text-red-700">{error}</p>}
        {!data && !error && <p className="mt-6 text-gray-600">Loading…</p>}

        {data && (
          <>
            <h2 className="mt-8 font-serif text-xl font-bold text-gray-900">The login step, last {data.statDays} days</h2>
            <div className="mt-3 bg-white border border-[#d4c5b0] overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Step</th>
                    <th className={th}>Count</th>
                    <th className={th}>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {funnel.map(([label, n, note]) => (
                    <tr key={label}>
                      <td className={td}>{label}</td>
                      <td className={`${td} font-semibold tabular-nums`}>{n}</td>
                      <td className={`${td} text-gray-600`}>{note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h2 className="mt-10 font-serif text-xl font-bold text-gray-900">The assistant, last {data.statDays} days</h2>
            <div className="mt-3 bg-white border border-[#d4c5b0] overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Measure</th>
                    <th className={th}>Count</th>
                    <th className={th}>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["Questions asked", t.assistant_question || 0, ""],
                      ["Started from an \"Ask about this\" link", t.assistant_ask_about || 0, pct(t.assistant_ask_about || 0, t.assistant_question || 0) + " of questions"],
                      ["Statements shown", t.assistant_statements_kept || 0, "Passed both checks"],
                      ["Statements removed by the checks", t.assistant_statements_removed || 0, pct(t.assistant_statements_removed || 0, (t.assistant_statements_kept || 0) + (t.assistant_statements_removed || 0)) + " of all statements written"],
                      ["Answers containing \"not established\"", t.assistant_not_established || 0, pct(t.assistant_not_established || 0, t.assistant_question || 0) + " of questions"],
                      ["Thumbs up", t.assistant_thumbs_up || 0, ""],
                      ["Thumbs down", t.assistant_thumbs_down || 0, ""],
                      ["New information saved", t.assistant_addition || 0, "Notes and uploads"],
                      ["Next steps ticked off", t.assistant_checklist_tick || 0, ""],
                      ["\"Update my analysis\" started", t.analysis_update || 0, ""],
                      ["Updated reports saved", t.analysis_update_done || 0, "Each uses one of an account's five updates"],
                      ["Home page opened", t.home_view || 0, ""],
                      ["Sets of further questions prepared", t.more_questions_round || 0, "\"Answer more questions\""],
                      ["Further questions answered", t.more_questions_answer || 0, ""],
                    ] as [string, number, string][]
                  ).map(([label, n, note]) => (
                    <tr key={label}>
                      <td className={td}>{label}</td>
                      <td className={`${td} font-semibold tabular-nums`}>{n}</td>
                      <td className={`${td} text-gray-600`}>{note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-sm text-gray-600">
              The removed statements themselves, with the reason for each, are stored with each conversation for review.
            </p>

            <h2 className="mt-10 font-serif text-xl font-bold text-gray-900">Who came back, by sign-up week</h2>
            <p className="mt-1 text-sm text-gray-600">
              "Came back after N days" means a signed-in visit N or more days after sign-up. Each column counts only
              accounts old enough to be judged.
            </p>
            <div className="mt-3 bg-white border border-[#d4c5b0] overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Week of</th>
                    <th className={th}>Logins created</th>
                    <th className={th}>After 1 day</th>
                    <th className={th}>After 7 days</th>
                    <th className={th}>After 30 days</th>
                  </tr>
                </thead>
                <tbody>
                  {data.cohorts.length === 0 && (
                    <tr>
                      <td className={td} colSpan={5}>No logins yet.</td>
                    </tr>
                  )}
                  {data.cohorts.map((c) => (
                    <tr key={c.week}>
                      <td className={td}>{date(c.week)}</td>
                      <td className={`${td} tabular-nums`}>{c.created}</td>
                      {([1, 7, 30] as const).map((n) => (
                        <td key={n} className={`${td} tabular-nums`}>
                          {c[`due${n}`] === 0 ? "too early" : `${c[`ret${n}`]} of ${c[`due${n}`]} (${pct(c[`ret${n}`], c[`due${n}`])})`}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h2 className="mt-10 font-serif text-xl font-bold text-gray-900">Accounts ({data.accounts.length})</h2>
            <div className="mt-3 bg-white border border-[#d4c5b0] overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Email</th>
                    <th className={th}>Created</th>
                    <th className={th}>Last seen</th>
                    <th className={th}>Reports</th>
                    <th className={th}>Days signed in</th>
                  </tr>
                </thead>
                <tbody>
                  {data.accounts.length === 0 && (
                    <tr>
                      <td className={td} colSpan={5}>No accounts yet.</td>
                    </tr>
                  )}
                  {data.accounts.map((a) => (
                    <tr key={a.id}>
                      <td className={`${td} break-all`}>
                        <Link href={`/admin/accounts/${a.id}`} className="text-[#8b2500] underline">
                          {a.email}
                        </Link>
                      </td>
                      <td className={td}>{date(a.createdAt)}</td>
                      <td className={td}>{date(a.lastSeenAt)}</td>
                      <td className={`${td} tabular-nums`}>{a.reports}</td>
                      <td className={`${td} tabular-nums`}>{a.daysActive}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
