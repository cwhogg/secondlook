"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Download, FileText, Loader2, Trash2 } from "lucide-react"
import { Layout } from "@/components/layout"
import type { AccountView } from "@/lib/types/account"
import { getMe, openSavedReport, restoreIntake, signOut } from "@/lib/accounts/client"
import { startNewAnalysis } from "@/lib/results/start-new-analysis"

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })

export default function AccountPage() {
  const router = useRouter()
  const [account, setAccount] = useState<AccountView | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [confirmReport, setConfirmReport] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [password, setPassword] = useState("")
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    getMe().then((me) => {
      if (!me.signedIn || !me.account) return router.replace("/sign-in")
      restoreIntake(me.account.intake)
      setAccount(me.account)
    })
  }, [router])

  async function open(id: string) {
    setOpening(id)
    setNotice(null)
    if (await openSavedReport(id)) return router.push("/results/analysis")
    setOpening(null)
    setNotice("That report could not be opened. Please try again.")
  }

  async function removeReport(id: string) {
    const res = await fetch(`/api/account/runs/${encodeURIComponent(id)}`, { method: "DELETE" })
    if (res.status === 200 && account) setAccount({ ...account, runs: account.runs.filter((r) => r.id !== id) })
    else setNotice("That report could not be deleted. Please try again.")
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault()
    setDeleting(true)
    setNotice(null)
    const res = await fetch("/api/account/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    })
    setDeleting(false)
    if (res.status === 200) {
      // Also clear this browser's copy of the answers and the report.
      startNewAnalysis({ push: () => {} })
      return router.replace("/?deleted=1")
    }
    setNotice(res.status === 401 ? "That password is not correct." : "The account could not be deleted. Please try again.")
  }

  if (!account) {
    return (
      <Layout>
        <div className="py-24 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#8b2500]" aria-label="Loading" />
        </div>
      </Layout>
    )
  }

  return (
    <Layout>
      <div className="max-w-2xl mx-auto px-4 py-8 sm:py-12 space-y-6">
        <div>
          <h1 className="font-serif text-3xl font-bold text-gray-900">My reports</h1>
          <p className="mt-1 text-sm text-gray-600 break-words">Signed in as {account.email}</p>
          {account.runs.length > 0 && (
            <p className="mt-2 text-sm">
              <Link href="/home" className="font-semibold text-[#8b2500] underline underline-offset-2">
                Go to your Home page
              </Link>
            </p>
          )}
        </div>

        {notice && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 px-3 py-2">
            {notice}
          </p>
        )}

        <section className="bg-white border border-[#d4c5b0]">
          {account.runs.length === 0 ? (
            <div className="p-5 sm:p-6">
              <p className="text-gray-800">No report is saved yet.</p>
              <p className="mt-1 text-sm text-gray-600">
                {account.intake
                  ? "Your answers are saved. Pick up where you left off and run the analysis."
                  : "Start an analysis and the report will be saved here when it is ready."}
              </p>
              <Link href="/start" className="mt-4 inline-block bg-[#8b2500] hover:bg-[#6d1d00] text-white font-semibold px-5 py-3">
                {account.intake ? "Continue my analysis" : "Start an analysis"}
              </Link>
            </div>
          ) : (
            <ul>
              {account.runs.map((run) => (
                <li key={run.id} className="p-4 sm:p-5 border-t first:border-t-0 border-[#e5ddd3] flex flex-wrap items-center gap-3">
                  <FileText className="h-5 w-5 text-[#8b2500] shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-gray-900">Report from {day(run.createdAt)}</p>
                    <p className="text-sm text-gray-600 break-words">
                      {run.top1Diagnosis ? `First on the list: ${run.top1Diagnosis}` : "Analysis complete"}
                      {run.refined ? " · refined with your answers" : ""}
                    </p>
                    <p className="mt-1 text-sm">
                      <Link href={`/assistant?run=${encodeURIComponent(run.id)}`} className="text-[#8b2500] underline font-semibold">
                        Ask about this report
                      </Link>
                      {" · "}
                      {run.integrativeId ? (
                        <Link href={`/results/integrative/${run.integrativeId}`} className="text-amber-800 underline font-semibold">
                          Integrative-medicine perspective
                        </Link>
                      ) : (
                        <Link href={`/analysis-integrative?clinicalRequestId=${encodeURIComponent(run.id)}`} className="text-amber-800 underline">
                          Add an integrative-medicine perspective (free)
                        </Link>
                      )}
                    </p>
                  </div>
                  <button
                    onClick={() => open(run.id)}
                    disabled={opening !== null}
                    className="inline-flex items-center gap-2 bg-[#8b2500] hover:bg-[#6d1d00] disabled:opacity-60 text-white font-semibold px-4 py-2.5 text-sm"
                  >
                    {opening === run.id && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    Open
                  </button>
                  {confirmReport === run.id ? (
                    <span className="flex items-center gap-2 text-sm">
                      <span className="text-gray-800">Delete permanently?</span>
                      <button onClick={() => { setConfirmReport(null); removeReport(run.id) }} className="text-red-700 font-semibold underline">
                        Yes, delete
                      </button>
                      <button onClick={() => setConfirmReport(null)} className="text-gray-700 underline">
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button
                      onClick={() => setConfirmReport(run.id)}
                      className="p-2 text-gray-500 hover:text-red-700"
                      aria-label={`Delete the report from ${day(run.createdAt)}`}
                      title="Delete this report"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {account.runs.length > 0 && (
          <p className="text-sm text-gray-600">
            Something changed?{" "}
            <button onClick={() => startNewAnalysis(router)} className="text-[#8b2500] underline">
              Start a new analysis
            </button>
            . Your saved reports stay here.
          </p>
        )}

        <section className="bg-white border border-[#d4c5b0] p-5 sm:p-6 space-y-4">
          <h2 className="font-serif text-xl font-bold text-gray-900">Your data</h2>
          <p className="text-sm text-gray-700">
            We keep your answers and reports until you delete them. An account that is not signed in to for 12 months is
            deleted, and we email you a month before.
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href="/api/account/export"
              className="inline-flex items-center gap-2 border border-gray-300 hover:border-[#8b2500] text-gray-900 font-semibold px-4 py-2.5 text-sm"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Download everything
            </a>
            <button
              onClick={async () => {
                await signOut()
                router.replace("/")
              }}
              className="border border-gray-300 hover:border-[#8b2500] text-gray-900 font-semibold px-4 py-2.5 text-sm"
            >
              Sign out
            </button>
          </div>

          {!confirmDelete ? (
            <button onClick={() => setConfirmDelete(true)} className="text-sm text-red-700 underline">
              Delete my account and everything in it
            </button>
          ) : (
            <form onSubmit={deleteAccount} className="border border-red-200 bg-red-50 p-4 space-y-3">
              <p className="text-sm text-gray-900">
                This permanently deletes your login, your saved answers and {account.runs.length === 1 ? "your report" : `all ${account.runs.length} reports`}.
                It cannot be undone. Enter your password to confirm.
              </p>
              <input
                type="password"
                autoComplete="current-password"
                aria-label="Password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-none bg-white text-base"
              />
              <div className="flex gap-3">
                <button type="submit" disabled={deleting} className="bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white font-semibold px-4 py-2.5 text-sm">
                  Delete permanently
                </button>
                <button type="button" onClick={() => { setConfirmDelete(false); setPassword("") }} className="px-4 py-2.5 text-sm text-gray-700 underline">
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </Layout>
  )
}
