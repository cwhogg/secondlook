// Browser-side helpers for the Home page and "Answer more questions".
import type { AccountRunSummary } from "@/lib/types/account"
import type { Addition, ConversationSummary } from "@/lib/types/assistant"
import type { InterviewAnswer, PanelMember, Possibility, PublicRound } from "@/lib/interview/types"
import { readEvents } from "@/lib/interview/client"
import type { AnsweredQuestion } from "@/lib/assistant/followup"

export interface HomeDiagnosis {
  rank: number
  name: string
  percent: number
  why: string
}

export interface HomeData {
  email: string
  reports: AccountRunSummary[]
  report: { id: string; createdAt: string; refined: boolean; diagnoses: HomeDiagnosis[] } | null
  record?: {
    about: string
    history: string
    symptoms: { term: string; phrase: string }[]
    absent: string[]
    labs: { name: string; value: string }[]
    suspected: string | null
    additions: Addition[]
    answers: AnsweredQuestion[]
  }
  questions?: { waiting: number; sets: number }
  conversations?: ConversationSummary[]
  /** `added` counts what an updated analysis would take in that this report did not have. */
  updates: { used: number; limit: number; added?: number }
}

/** Everything the Home page shows, or "signed-out". */
export async function loadHome(runId?: string | null): Promise<HomeData | "signed-out" | null> {
  try {
    const res = await fetch(`/api/home${runId ? `?run=${encodeURIComponent(runId)}` : ""}`, { cache: "no-store" })
    if (res.status === 401) return "signed-out"
    if (!res.ok) return null
    return (await res.json()) as HomeData
  } catch {
    return null
  }
}

export type MoreRound = PublicRound & { n: number; answered: string[] }
export type MoreEvent =
  | { type: "round-started"; panel: PanelMember[] }
  | { type: "specialist-done"; by: string; questionCount: number; enough: boolean; focus?: string; leading?: Possibility[] }
  | { type: "specialist-failed"; by: string }
  | { type: "choosing" }
  | { type: "round"; panel: PanelMember[]; round: MoreRound; resumed?: boolean }
  | { type: "error"; error: string }

const MORE_ERRORS: Record<string, string> = {
  "rate-limited": "Your AI specialists have prepared several sets of questions in the last hour. Please try again later.",
  "no-more-rounds": "Your AI specialists have asked all the questions they can for this report. You can update your analysis with what you have added.",
  "signed-out": "Please sign in again.",
}

/** Asks the report's AI specialists for their next questions. Events arrive as each one finishes. */
export async function moreQuestions(runId: string, onEvent: (e: MoreEvent) => void): Promise<{ panel: PanelMember[]; round: MoreRound; resumed: boolean }> {
  const res = await fetch(`/api/assistant/${encodeURIComponent(runId)}/questions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null)
    throw new Error(MORE_ERRORS[body?.error] || "Your AI specialists could not be reached. Please try again.")
  }
  let out: { panel: PanelMember[]; round: MoreRound; resumed: boolean } | null = null
  await readEvents<MoreEvent>(res.body, (e) => {
    if (e.type === "error") throw new Error(e.error)
    if (e.type === "round") out = { panel: e.panel, round: e.round, resumed: !!e.resumed }
    onEvent(e)
  })
  if (!out) throw new Error("Your AI specialists did not finish. Please try again.")
  return out
}

/**
 * Saves answers to further questions. The server keeps one record per report
 * and rewrites it whole, so two saves at once could lose an answer: the page
 * sends them one request at a time, each carrying every answer of the set.
 */
export async function answerMore(runId: string, answers: Omit<InterviewAnswer, "at">[]): Promise<boolean> {
  try {
    const res = await fetch(`/api/assistant/${encodeURIComponent(runId)}/questions/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    })
    return res.ok
  } catch {
    return false
  }
}

/**
 * "Update my analysis": puts the fuller history back into the intake and
 * says where to go. The analysis itself starts only after the person has
 * checked "What we understood" and agreed, as for a first analysis.
 */
export async function startUpdate(runId: string): Promise<{ next: string } | { error: "limit" | "nothing" | "failed" }> {
  let res: Response
  try {
    res = await fetch(`/api/assistant/${encodeURIComponent(runId)}/update`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
  } catch {
    return { error: "failed" }
  }
  const data = await res.json().catch(() => null)
  if (res.status === 403 && data?.error === "update-limit") return { error: "limit" }
  if (res.status === 400 && data?.error === "nothing-added") return { error: "nothing" }
  if (res.status !== 200 || !data?.intake) return { error: "failed" }
  try {
    for (const k of ["step1Data", "step2Data", "step3Data"] as const) if (data.intake[k]) localStorage.setItem(k, JSON.stringify(data.intake[k]))
    localStorage.removeItem("step5Data")
    localStorage.removeItem("step5PreviewParse")
    for (const k of ["analysisResults", "analysisInputsKey", "originalAnalysisResults", "clinicalRequestId"]) sessionStorage.removeItem(k)
  } catch {
    /* storage unavailable */
  }
  return { next: data.complete ? "/start/review" : "/start" }
}

/** What the "Update my analysis" button says about the limit. */
export function updatesLeftLine(updates: { used: number; limit: number }): string {
  const left = Math.max(0, updates.limit - updates.used)
  if (left === 0) return `You have used all ${updates.limit} updates of your analysis.`
  return `${left} of ${updates.limit} updates left.`
}
