"use client"

import { useEffect, useState } from "react"
import Link from "next/link"

const when = (iso: string) => new Date(iso).toLocaleString()
const LABEL: Record<string, string> = {
  signup: "Created the login",
  signin: "Signed in",
  signout: "Signed out",
  return_visit: "Came back on a new day",
  run_saved: "Report saved to the account",
  report_reopened: "Reopened a saved report",
  password_reset: "Reset the password",
  export: "Downloaded their data",
  assistant_question: "Asked the assistant a question",
  assistant_addition: "Added new information",
  analysis_update: "Started an updated analysis",
  analysis_update_done: "An updated report was saved (uses one of five updates)",
  more_questions_round: "Asked for more questions from the AI specialists",
  more_questions_answer: "Answered a further question",
  home_view: "Opened the Home page",
}

export default function AdminAccountPage({ params }: { params: { id: string } }) {
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch(`/api/admin/accounts/${params.id}`, { cache: "no-store" })
      .then(async (r) => (r.ok ? setData(await r.json()) : setError(`Could not load (${r.status})`)))
      .catch(() => setError("Could not load"))
  }, [params.id])

  return (
    <div className="min-h-screen bg-[#f5f0eb]">
      <div className="max-w-3xl mx-auto px-4 py-8">
        <Link href="/admin/accounts" className="inline-block text-sm text-[#8b2500] hover:underline mb-4">
          ← Accounts
        </Link>
        {error && <p className="text-red-700">{error}</p>}
        {!data && !error && <p className="text-gray-600">Loading…</p>}
        {data && (
          <>
            <h1 className="font-serif text-2xl font-bold text-gray-900 break-all">{data.account.email}</h1>
            <dl className="mt-4 bg-white border border-[#d4c5b0] p-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-gray-500">Created</dt><dd>{when(data.account.createdAt)}</dd>
              <dt className="text-gray-500">Last seen</dt><dd>{when(data.account.lastSeenAt)}</dd>
              <dt className="text-gray-500">Days signed in</dt><dd>{data.account.activeDays.length}</dd>
              <dt className="text-gray-500">Consent version</dt><dd>{data.account.consentVersion}</dd>
              <dt className="text-gray-500">Saved intake answers</dt><dd>{data.account.hasSavedIntake ? "Yes" : "No"}</dd>
            </dl>

            <h2 className="mt-8 font-serif text-xl font-bold text-gray-900">Reports ({data.runs.length})</h2>
            <ul className="mt-3 bg-white border border-[#d4c5b0]">
              {data.runs.length === 0 && <li className="p-4 text-sm text-gray-600">None saved.</li>}
              {data.runs.map((r: any) => (
                <li key={r.id} className="p-4 border-t first:border-t-0 border-[#e5ddd3] text-sm">
                  <Link href={`/admin/runs/${r.id}`} className="text-[#8b2500] underline">
                    {when(r.createdAt)}
                  </Link>{" "}
                  · {r.summary?.top1Diagnosis || "no diagnosis"}
                  {r.summary?.refined ? " · refined" : ""}
                </li>
              ))}
            </ul>

            <h2 className="mt-8 font-serif text-xl font-bold text-gray-900">Timeline</h2>
            <ol className="mt-3 bg-white border border-[#d4c5b0]">
              {data.events.length === 0 && <li className="p-4 text-sm text-gray-600">No events recorded.</li>}
              {data.events.map((e: any, i: number) => (
                <li key={i} className="p-3 border-t first:border-t-0 border-[#e5ddd3] text-sm flex flex-wrap gap-x-4">
                  <span className="text-gray-500 tabular-nums">{when(e.at)}</span>
                  <span className="text-gray-900">{LABEL[e.type] || e.type}</span>
                  {e.detail && <span className="text-gray-500 break-all">{e.detail}</span>}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  )
}
