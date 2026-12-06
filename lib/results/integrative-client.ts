// Browser-side helpers for the integrative-perspective report of a clinical run.

const cacheKey = (clinicalRequestId: string) => `integrativeRunFor:${clinicalRequestId}`

export function rememberIntegrativeId(clinicalRequestId: string, id: string): void {
  try {
    sessionStorage.setItem(cacheKey(clinicalRequestId), id)
  } catch {
    /* storage unavailable */
  }
}

/** The integrative report already made from this run, if any (this tab's memory first, then the server). */
export async function findIntegrativeId(clinicalRequestId: string): Promise<string | null> {
  try {
    const cached = sessionStorage.getItem(cacheKey(clinicalRequestId))
    if (cached) return cached
  } catch {
    /* fall through to the server */
  }
  try {
    const res = await fetch(`/api/get-analysis/${encodeURIComponent(clinicalRequestId)}`, { cache: "no-store" })
    const data = await res.json().catch(() => null)
    if (data?.integrativeId) {
      rememberIntegrativeId(clinicalRequestId, data.integrativeId)
      return data.integrativeId
    }
  } catch {
    /* network blip */
  }
  return null
}

/** Wait for a run that is in progress elsewhere (another page or tab). Null after about four minutes. */
export async function waitForIntegrative(clinicalRequestId: string, isCancelled: () => boolean): Promise<string | null> {
  const deadline = Date.now() + 4 * 60 * 1000
  while (Date.now() < deadline && !isCancelled()) {
    await new Promise((r) => setTimeout(r, 6000))
    if (isCancelled()) return null
    const id = await findIntegrativeId(clinicalRequestId)
    if (id) return id
  }
  return null
}

/**
 * Start the integrative panel and resolve with the report id. The server
 * returns the existing report if there is one and refuses to run two at
 * once, so calling this from more than one page is safe.
 */
export async function runIntegrative(
  clinicalRequestId: string,
  isCancelled: () => boolean,
  onProgress?: (msg: any) => void,
): Promise<string | null> {
  const res = await fetch("/api/analyze-integrative-v1", {
    method: "POST",
    headers: { "Content-Type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ clinicalRequestId }),
  })
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "")
    throw new Error(`Request failed (${res.status}). ${detail.slice(0, 200)}`)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  while (!isCancelled()) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const events = buffer.split("\n\n")
    buffer = events.pop() || ""
    for (const raw of events) {
      const line = raw.split("\n").find((l) => l.startsWith("data: "))
      if (!line) continue
      let msg: any
      try {
        msg = JSON.parse(line.slice(6))
      } catch {
        continue
      }
      if (msg.type === "result" && msg.requestId) {
        rememberIntegrativeId(clinicalRequestId, msg.requestId)
        return msg.requestId
      }
      if (msg.type === "pending") return waitForIntegrative(clinicalRequestId, isCancelled)
      if (msg.type === "error") throw new Error(msg.error || "Integrative pipeline error")
      onProgress?.(msg)
    }
  }
  if (isCancelled()) return null
  // The connection ended without a result (it can drop on a phone); the run continues on the server.
  return waitForIntegrative(clinicalRequestId, isCancelled)
}
