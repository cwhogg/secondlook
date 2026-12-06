// The visitor's delivered report lives in sessionStorage, which the browser
// empties when the tab closes. The server keeps the run for 90 days, so this
// module keeps a small pointer to it in localStorage (the run id — no health
// data) and rebuilds the tab's copy from the server when a results page is
// opened without one. "Start new analysis" removes the pointer.

const KEY = "sl_last_run"
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000 // matches the server's retention

export interface LastRun {
  requestId: string
  completedAt: number
  /** Fingerprint of the intake answers the report was made from. */
  inputsKey?: string
}

/** The fields of a pipeline result the results pages read from sessionStorage. */
export function shapeAnalysisForSession(analysis: any) {
  return {
    differentialDiagnoses: analysis.differentialDiagnoses || [],
    // "What published sources say" — present only when the lookup step produced checked statements.
    sourcedFindings: analysis.sourcedFindings || undefined,
    // Present only when a common explanation passed the display gate.
    commonExplanations: analysis.commonExplanations || undefined,
    differentialClusters: analysis.differentialClusters || [],
    familyEnrichments: analysis.familyEnrichments || undefined,
    excludedCommonDiagnoses: analysis.excludedCommonDiagnoses || [],
    dataGaps: analysis.dataGaps || [],
    recommendedTesting: analysis.recommendedTesting || [],
    nextSteps: analysis.nextSteps || {},
    overallAssessment: analysis.overallAssessment || "",
    patientHypothesisAnalysis: analysis.patientHypothesisAnalysis || null,
    pipelineMetadata: analysis.pipelineMetadata || null,
    clarifyingQuestions: analysis.clarifyingQuestions || undefined,
    lowConfidenceWarning: analysis.lowConfidenceWarning || undefined,
  }
}

export function rememberLastRun(run: LastRun): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(run))
  } catch {
    /* storage unavailable — the report still shows in this tab */
  }
}

export function readLastRun(): LastRun | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const p = JSON.parse(raw)
    if (!p?.requestId || typeof p.completedAt !== "number") return null
    if (Date.now() - p.completedAt > MAX_AGE_MS) return null
    return p
  } catch {
    return null
  }
}

export function forgetLastRun(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

/**
 * Write a saved run (the payload of /api/get-analysis or /api/account/runs)
 * into sessionStorage in the shape the results pages read.
 */
export function writeReportToSession(data: any, requestId: string, last?: LastRun): void {
  const firstPass = shapeAnalysisForSession(data.analysisResult)
  const refined = data.refinedResult
  const current = refined
    ? {
        ...firstPass,
        differentialDiagnoses: refined.differentialDiagnoses || firstPass.differentialDiagnoses,
        overallAssessment: refined.overallAssessment || firstPass.overallAssessment,
        // The first-pass block is never carried over to a refined ranking.
        commonExplanations: refined.commonExplanations || undefined,
        refinement: { answers: refined.answers, deltas: refined.deltas, refinedAt: refined.refinedAt },
      }
    : firstPass

  const demographics = data.patientCase?.demographics || {}
  sessionStorage.setItem("analysisResults", JSON.stringify(current))
  if (refined) sessionStorage.setItem("originalAnalysisResults", JSON.stringify(firstPass))
  sessionStorage.setItem(
    "analysisMetadata",
    JSON.stringify({
      timestamp: new Date(data.createdAt || last?.completedAt || Date.now()).toLocaleString(),
      processingTime: data.durationMs,
      patientAge: demographics.age,
      patientSex: demographics.sex,
      patientHypothesis: data.patientCase?.patientHypothesis || undefined,
    }),
  )
  if (data.patientCase) sessionStorage.setItem("analysisPatientCase", JSON.stringify(data.patientCase))
  if (last?.inputsKey) sessionStorage.setItem("analysisInputsKey", last.inputsKey)
  else sessionStorage.removeItem("analysisInputsKey")
  if (!refined) sessionStorage.removeItem("originalAnalysisResults")
  sessionStorage.setItem("clinicalRequestId", requestId)
}

/**
 * Make sure this tab has the visitor's report. Returns true when
 * sessionStorage holds one (already, or after fetching the saved run).
 * Never throws; on any failure the caller behaves as it did before.
 */
export async function restoreLastRun(): Promise<boolean> {
  try {
    if (sessionStorage.getItem("analysisResults")) return true
    const last = readLastRun()
    if (!last) return false

    const res = await fetch(`/api/get-analysis/${encodeURIComponent(last.requestId)}`)
    const data = await res.json().catch(() => null)
    if (data?.status !== "complete" || !data.analysisResult) {
      // 404 = the saved run is gone (expired or never stored): stop asking.
      if (res.status === 404) forgetLastRun()
      return false
    }

    writeReportToSession(data, last.requestId, last)
    return true
  } catch {
    return false
  }
}
