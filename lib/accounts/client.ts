// Browser-side helpers for accounts. Server code lives in the other files of this folder.
import type { AccountView, SavedIntake } from "@/lib/types/account"

export interface Me {
  signedIn: boolean
  account?: AccountView
}

async function post(path: string, body: unknown): Promise<{ status: number; data: any }> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  })
  return { status: res.status, data: await res.json().catch(() => null) }
}

export async function getMe(): Promise<Me> {
  try {
    const res = await fetch("/api/account/me", { cache: "no-store" })
    const data = await res.json()
    return data?.signedIn ? { signedIn: true, account: data.account } : { signedIn: false }
  } catch {
    return { signedIn: false }
  }
}

function read(storage: Storage, key: string): any {
  try {
    const raw = storage.getItem(key)
    return raw ? JSON.parse(raw) : undefined
  } catch {
    return undefined
  }
}

/** The intake answers this browser holds, to save with the account. */
export function collectIntake(): Omit<SavedIntake, "savedAt"> | undefined {
  if (typeof window === "undefined") return undefined
  const step1Data = read(localStorage, "step1Data")
  const step2Data = read(localStorage, "step2Data")
  if (!step1Data && !step2Data) return undefined
  return { step1Data, step2Data, step3Data: read(localStorage, "step3Data"), step5Data: read(localStorage, "step5Data") }
}

/** Put saved intake answers into a browser that has none (a sign-in on another device). */
export function restoreIntake(intake?: SavedIntake): void {
  if (!intake || typeof window === "undefined") return
  try {
    for (const key of ["step1Data", "step2Data", "step3Data", "step5Data"] as const) {
      if (intake[key] != null && !localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(intake[key]))
    }
  } catch {
    /* storage unavailable */
  }
}

/** The run this tab is waiting for or looking at, if any. */
export function currentRunId(): string | undefined {
  if (typeof window === "undefined") return undefined
  try {
    return (
      sessionStorage.getItem("clinicalRequestId") ||
      sessionStorage.getItem("pendingAnalysisRequestId") ||
      read(localStorage, "sl_pending_run")?.requestId ||
      read(localStorage, "sl_last_run")?.requestId ||
      undefined
    )
  } catch {
    return undefined
  }
}

/** Tells header links and banners that the sign-in state changed, without a page reload. */
const ACCOUNT_EVENT = "sl-account-changed"
function announce(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ACCOUNT_EVENT))
}
export function onAccountChange(listener: () => void): () => void {
  window.addEventListener(ACCOUNT_EVENT, listener)
  return () => window.removeEventListener(ACCOUNT_EVENT, listener)
}

export type AuthError = "exists" | "wrong-credentials" | "rate-limited" | "invalid" | "server"

export async function signUp(input: {
  email: string
  password: string
  source: "waiting" | "gate" | "results" | "page"
}): Promise<{ account?: AccountView; error?: AuthError; field?: string }> {
  const { status, data } = await post("/api/account/signup", {
    ...input,
    adult: true,
    requestId: currentRunId(),
    intake: collectIntake(),
  })
  if (status === 200 && data?.account) {
    announce()
    return { account: data.account }
  }
  return { error: (data?.error as AuthError) || "server", field: data?.field }
}

export async function signIn(input: { email: string; password: string }): Promise<{ account?: AccountView; error?: AuthError }> {
  const { status, data } = await post("/api/account/signin", { ...input, requestId: currentRunId(), intake: collectIntake() })
  if (status === 200 && data?.account) {
    announce()
    return { account: data.account }
  }
  return { error: (data?.error as AuthError) || "server" }
}

/** Save the run and intake this tab holds to the signed-in account. Safe to call more than once. */
export async function saveCurrentRun(): Promise<AccountView | undefined> {
  const { status, data } = await post("/api/account/claim", { requestId: currentRunId(), intake: collectIntake() })
  return status === 200 ? data?.account : undefined
}

export async function signOut(): Promise<void> {
  await post("/api/account/signout", {})
  announce()
}

/** Anonymous counter for the admin funnel. Skipped for muted (internal) browsers. */
export function countStep(stat: "card_shown" | "gate_shown" | "skipped"): void {
  try {
    if (localStorage.getItem("sl_no_track") === "1") return
  } catch {
    /* proceed */
  }
  post("/api/account/stat", { stat }).catch(() => {})
}

/** Load one of the account's saved reports into this tab, the way a fresh analysis would be. */
export async function openSavedReport(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/account/runs/${encodeURIComponent(id)}`, { cache: "no-store" })
    const data = await res.json().catch(() => null)
    if (res.status !== 200 || data?.status !== "complete") return false
    const { writeReportToSession } = await import("@/lib/results/last-run")
    writeReportToSession(data, id)
    return true
  } catch {
    return false
  }
}
