"use client"

import { useState, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { AnalysisProgress } from "@/components/analysis-progress"
import { loadInterview } from "@/lib/interview/client"
import { TestUserGroundTruthBanner } from "@/components/test-user-ground-truth-banner"
import { mapSingleSymptom } from "@/lib/symptom-parser"
import { composeAge } from "@/lib/age"
import { trackEvent, visitSource } from "@/lib/session-tracker"
import type { PipelineProgress } from "@/lib/types/pipeline"
import { readLastRun, rememberLastRun, restoreLastRun, shapeAnalysisForSession } from "@/lib/results/last-run"
import { SaveCard, WhySave } from "@/components/account/save-card"
import { countStep, getMe, saveCurrentRun, type Me } from "@/lib/accounts/client"

interface Step1Data {
  age: string
  ageUnit?: string
  biologicalSex: string
}

interface Step2Data {
  primaryConcern: string
  mainSymptomStart?: string
  severity?: number
  // Legacy fields tolerated for in-flight drafts started before the
  // restructure: labs used to live on step-2; the patient-theory field
  // was removed.
  labResults?: any[]
  patientHypothesis?: string
  noIdea?: boolean
}

interface Step3Data {
  labResults?: any[]
  photos?: Step4SymptomPhoto[]
  documents?: { fileName: string; extractedText: string }[]
}

interface Step4SymptomPhoto {
  description: string
  bodyPart?: string
  fileName?: string
}

interface Step4Data {
  photos?: Step4SymptomPhoto[]
}

interface Step5Data {
  // Review step's clarifications field. localStorage key stayed
  // 'step5Data' after the step-5 -> step-4 URL rename to keep in-flight
  // drafts intact.
  clarifications?: string
  // Legacy consent fields — some old drafts landed here before the
  // consent step was renumbered to step-5 (localStorage key 'step6Data').
  consentAnalysis?: boolean
  consentNotSubstitute?: boolean
  consentAccurate?: boolean
  // Legacy fields tolerated for drafts in flight at the time of the
  // step-2 ⇄ step-5 swap.
  mainSymptomStart?: string
  severity?: number
}

function combineNarrativeAndPhotos(
  primaryConcern: string,
  photos: Step4SymptomPhoto[] | undefined,
): string {
  const ps = Array.isArray(photos) ? photos : []
  if (ps.length === 0) return primaryConcern
  const block = ps
    .map((p) =>
      p.bodyPart ? `${p.bodyPart}: ${p.description}` : p.description,
    )
    .join("\n")
  const sep = primaryConcern.trim()
    ? "\n\n--- Visible findings (from uploaded photos) ---\n\n"
    : ""
  return `${primaryConcern}${sep}${block}`
}

/**
 * The Review step already parsed the narrative and mapped every symptom so
 * it could show the visitor the list. Reuse that result when it covers
 * exactly the input we would send now (same text, age, sex): the list the
 * visitor reviewed is then the list that gets analysed, and the run skips a
 * repeat parse + UMLS pass (~13s). Returns null — caller parses fresh — when
 * clarifications were added after the Review parse, an input changed, or
 * nothing usable was saved (including drafts saved before this existed).
 */
function readReviewParse(
  text: string,
  age: string,
  sex: string,
): { symptoms: any[]; excludedFindings: any[]; mapped: any[] } | null {
  try {
    const raw = localStorage.getItem("step5PreviewParse")
    if (!raw) return null
    const saved = JSON.parse(raw)
    if (saved.combinedNarrative !== text || saved.patientAge !== age || saved.patientSex !== sex) return null
    if (!Array.isArray(saved.symptoms) || saved.symptoms.length === 0) return null
    if (!Array.isArray(saved.mapped) || saved.mapped.length !== saved.symptoms.length) return null
    return {
      symptoms: saved.symptoms,
      excludedFindings: Array.isArray(saved.excludedFindings) ? saved.excludedFindings : [],
      mapped: saved.mapped,
    }
  } catch {
    return null
  }
}

/**
 * Short fingerprint of everything the visitor entered. Stored with a
 * delivered result so that arriving on /analysis again with the SAME
 * answers (Back from results, or pressing Start a second time) shows the
 * report they already have instead of starting a second full, paid run.
 * Any edit to the intake changes the fingerprint and runs normally.
 */
function inputsFingerprint(): string {
  let h = 5381
  for (const key of ["step1Data", "step2Data", "step3Data", "step5Data"]) {
    const v = localStorage.getItem(key) || ""
    for (let i = 0; i < v.length; i++) h = ((h << 5) + h + v.charCodeAt(i)) | 0
    h = ((h << 5) + h + 124) | 0
  }
  return String(h >>> 0)
}

/**
 * Common success handler. Used by both the SSE 'result' event and the
 * resume-from-KV path so they produce identical sessionStorage + nav.
 */
function handleAnalysisResult(
  analysis: any,
  startTime: number,
  parsedStep1: Step1Data,
  parsedStep2: Step2Data,
  analysisPayload: any,
  router: ReturnType<typeof useRouter>,
) {
  const processingTime = Date.now() - startTime
  const analysisResults = shapeAnalysisForSession(analysis)
  const analysisMetadata = {
    timestamp: new Date().toLocaleString(),
    processingTime,
    patientAge: composeAge(parsedStep1.age, parsedStep1.ageUnit),
    patientSex: parsedStep1.biologicalSex,
    patientHypothesis: parsedStep2.patientHypothesis,
  }
  sessionStorage.setItem("analysisResults", JSON.stringify(analysisResults))
  sessionStorage.setItem("analysisMetadata", JSON.stringify(analysisMetadata))
  sessionStorage.setItem("analysisPatientCase", JSON.stringify(analysisPayload))
  sessionStorage.setItem("analysisInputsKey", inputsFingerprint())
  // Pending-request markers no longer needed once delivery succeeds.
  const requestId = sessionStorage.getItem("pendingAnalysisRequestId") || undefined
  // Persist the completed run's id under a durable key BEFORE clearing the
  // pending markers — the results page needs it for the integrative CTA
  // (both the manual button and the review-step opt-in auto-run).
  if (requestId) sessionStorage.setItem("clinicalRequestId", requestId)
  // The tab's copy disappears when the tab closes; this pointer lets the
  // results pages fetch the saved run again (lib/results/last-run.ts).
  if (requestId) rememberLastRun({ requestId, completedAt: Date.now(), inputsKey: inputsFingerprint() })
  sessionStorage.removeItem("pendingAnalysisRequestId")
  sessionStorage.removeItem("pendingAnalysisStartedAt")
  clearPendingRun()
  const top1 = analysisResults.differentialDiagnoses[0]
  trackEvent("analysis-complete", {
    step: 8,
    analysis: {
      requestId,
      top1Diagnosis: top1?.diagnosis,
      top1Confidence: typeof top1?.confidenceScore === "number" ? top1.confidenceScore : undefined,
    },
  })
  // The page decides what happens next: straight to the results for a
  // signed-in visitor, or the "save your report" step for anyone else.
  if (onResultReady) onResultReady()
  else router.push("/results/analysis")
}

/** Set by the mounted page; see the note at the end of handleAnalysisResult. */
let onResultReady: (() => void) | null = null

// Durable pointer to the in-flight run, in localStorage so it survives a tab
// close / browser restart (sessionStorage does not). Lets a returning visitor
// resume instead of starting a duplicate analysis.
const PENDING_RUN_KEY = "sl_pending_run"
function writePendingRun(requestId: string, startedAt: number) {
  try {
    localStorage.setItem(PENDING_RUN_KEY, JSON.stringify({ requestId, startedAt }))
  } catch {
    /* ignore */
  }
}
function readPendingRun(): { requestId: string; startedAt: number } | null {
  try {
    const raw = localStorage.getItem(PENDING_RUN_KEY)
    if (!raw) return null
    const p = JSON.parse(raw)
    if (p?.requestId && typeof p.startedAt === "number") return p
  } catch {
    /* ignore */
  }
  return null
}
function clearPendingRun() {
  try {
    localStorage.removeItem(PENDING_RUN_KEY)
  } catch {
    /* ignore */
  }
}

/**
 * Resume polling for the persisted analysisResult by requestId. Polls every
 * 5s for up to 14 min from startedAt. Returns the completed run (result +
 * patient case) on success; null on timeout / abort / server-reported error.
 * The server keeps the pipeline alive after a disconnect, so this succeeds
 * even when the original SSE connection died.
 */
async function tryResumeFromKv(
  requestId: string,
  startedAt: number,
  abortRef: React.RefObject<AbortController | null>,
): Promise<{ analysisResult: any; patientCase?: any } | null> {
  // The server route may run for 800 s (maxDuration); wait a little longer than that.
  const MAX_AGE_MS = 14 * 60 * 1000
  const POLL_MS = 5000
  while (Date.now() - startedAt < MAX_AGE_MS) {
    if (abortRef.current?.signal.aborted) return null
    try {
      const res = await fetch(`/api/get-analysis/${encodeURIComponent(requestId)}`)
      const data = await res.json().catch(() => null)
      if (data?.status === "complete" && data?.analysisResult) {
        return { analysisResult: data.analysisResult, patientCase: data.patientCase }
      }
      if (data?.status === "error") {
        return null // the run failed server-side — stop polling, offer a fresh start
      }
      // running (202) / pending (404) -> keep polling
    } catch {
      // network blip, keep polling
    }
    await new Promise((r) => setTimeout(r, POLL_MS))
  }
  return null
}

export default function AnalysisPage() {
  const router = useRouter()
  const [progress, setProgress] = useState(0)
  const [pipelineEvents, setPipelineEvents] = useState<PipelineProgress[]>([])
  // Medical references each specialist has checked, counted from the run's
  // log as it streams. Only the counts are kept: the search terms are raw.
  const [lookups, setLookups] = useState<Record<string, number>>({})
  // The specialists who asked the interview questions, when this analysis
  // follows an interview, so the screen can say if the panel differs.
  const [interviewPanel, setInterviewPanel] = useState<string[] | undefined>(undefined)
  useEffect(() => {
    try {
      if (sessionStorage.getItem("sl_from_interview") === "1") setInterviewPanel(loadInterview()?.panel.map((p) => p.type))
    } catch {
      /* ignore */
    }
  }, [])
  const [preTriageSymptoms, setPreTriageSymptoms] = useState<Array<{
    originalPhrase: string
    medicalTerm: string
    code: string | null
    codeSystem: 'SNOMED' | 'UMLS CUI' | null
  }>>([])
  const [error, setError] = useState<string | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const hasStartedRef = useRef(false)

  // ---- account: the login is offered once the result is ready, not during the wait
  // (owner's decision, 2026-12-06: ask after the visitor has seen the work done) ----
  const [me, setMe] = useState<Me | null>(null) // null = not known yet
  const [resultReady, setResultReady] = useState(false)
  useEffect(() => {
    getMe().then((m) => {
      setMe(m)
      if (!m.signedIn) countStep("card_shown")
    })
    onResultReady = () => setResultReady(true)
    return () => {
      onResultReady = null
    }
  }, [])
  // A signed-in visitor goes straight to the results; the run is saved to their account first.
  useEffect(() => {
    if (!resultReady || !me) return
    if (me.signedIn) {
      saveCurrentRun().finally(() => router.push("/results/analysis"))
    } else {
      countStep("gate_shown")
    }
  }, [resultReady, me, router])

  useEffect(() => {
    const startAnalysis = async () => {
      if (hasStartedRef.current) return
      hasStartedRef.current = true

      // SAME CASE, ALREADY ANALYSED: this tab holds a delivered report for
      // exactly these answers. Show it; do not run the pipeline again.
      try {
        if (
          sessionStorage.getItem("analysisResults") &&
          sessionStorage.getItem("analysisInputsKey") === inputsFingerprint()
        ) {
          router.replace("/results/analysis")
          return
        }
      } catch {
        /* storage unavailable — fall through and run */
      }

      // SAME CASE, ANALYSED EARLIER (tab or browser was closed since): the
      // saved run is on the server. Reopen it; do not run the pipeline again.
      if (readLastRun()?.inputsKey === inputsFingerprint() && (await restoreLastRun())) {
        router.replace("/results/analysis")
        return
      }

      // EARLY RESUME (returning visitor / reopened tab): if a recent run is
      // still pending in localStorage, poll for its result instead of kicking
      // off a fresh (duplicate, paid) analysis. The server keeps the pipeline
      // alive after a disconnect, so this recovers the in-flight run.
      const pending = readPendingRun()
      if (pending && Date.now() - pending.startedAt < 15 * 60 * 1000) {
        setPipelineEvents([
          {
            stage: "heartbeat",
            stageNumber: 0,
            totalStages: 7,
            percentage: Math.max(5, Math.min(95, Math.round(((Date.now() - pending.startedAt) / (10 * 60_000)) * 100))),
            detail: "Welcome back — checking on your analysis…",
            data: null,
          } as any,
        ])
        const resumed = await tryResumeFromKv(pending.requestId, pending.startedAt, abortControllerRef)
        if (resumed && !abortControllerRef.current?.signal.aborted) {
          // A reopened tab has no sessionStorage from the original one, so
          // hand the run id to the success handler explicitly. Without it the
          // results pages had no id for the integrative panel, feedback, or
          // saving a refinement.
          sessionStorage.setItem("pendingAnalysisRequestId", pending.requestId)
          handleAnalysisResult(
            resumed.analysisResult,
            pending.startedAt,
            JSON.parse(localStorage.getItem("step1Data") || "{}"),
            JSON.parse(localStorage.getItem("step2Data") || "{}"),
            resumed.patientCase || JSON.parse(sessionStorage.getItem("analysisPatientCase") || "{}"),
            router,
          )
          return
        }
        // Resume failed / timed out / errored — clear it and start fresh.
        clearPendingRun()
      }

      const step1Data = localStorage.getItem("step1Data")
      const step2Data = localStorage.getItem("step2Data")
      const step3Data = localStorage.getItem("step3Data")
      // step4Data is optional post-consolidation. It used to hold photos;
      // photos now live in step3Data.photos. We still honor a legacy
      // step4Data when present (mid-flow users).
      const step4Data = localStorage.getItem("step4Data")
      const step5Data = localStorage.getItem("step5Data")
      const step6Data = localStorage.getItem("step6Data")

      if (!step1Data || !step2Data || !step3Data || !step5Data || !step6Data) {
        // After the intake renumbering: /step-4 hosts what step5Data
        // saves (review), /step-5 hosts what step6Data saves (consent).
        // localStorage keys retained for backwards-compat with in-flight
        // sessions.
        const missing = !step1Data
          ? "/step-1"
          : !step2Data
            ? "/step-2"
            : !step3Data
              ? "/step-3"
              : !step5Data
                ? "/step-4"
                : "/step-5"
        router.push(missing)
        return
      }

      try {
        const parsedStep1: Step1Data = JSON.parse(step1Data)
        const parsedStep2: Step2Data = JSON.parse(step2Data)
        const parsedStep3: Step3Data = JSON.parse(step3Data)
        // Photos: prefer step3Data.photos (post-consolidation location),
        // fall back to legacy step4Data.photos.
        const legacyStep4: Step4Data | null = step4Data ? JSON.parse(step4Data) : null
        const photos = parsedStep3.photos ?? legacyStep4?.photos ?? []
        const parsedStep5: Step5Data = JSON.parse(step5Data)
        JSON.parse(step6Data) // validate step6 (consents) is present

        // Combined narrative = the written history (step-2), any
        // symptom-photo descriptions from step-3, AND any clarifications
        // the user added on the review step. Prior to this the review-
        // step clarifications were silently dropped, so a user who typed
        // "test" on step-2 and wrote their real story in review got a
        // 'symptom description too short' failure from parse-symptoms
        // even though they'd typed hundreds of words in the review box.
        // (Ellen DaSilva session 2026-07-08T17:26Z surfaced this.)
        const primaryNarrative = parsedStep2.primaryConcern || ""
        const clarifications = (parsedStep5.clarifications || "").trim()
        const withClarifications = clarifications
          ? `${primaryNarrative}${primaryNarrative.trim() ? "\n\n" : ""}${clarifications}`
          : primaryNarrative
        const combinedNarrative = combineNarrativeAndPhotos(withClarifications, photos)

        // ===== STAGE 0: SYMPTOM EXTRACTION =====
        setPipelineEvents([{
          stage: 'extraction',
          stageNumber: 0,
          totalStages: 7,
          percentage: 2,
          detail: 'Parsing symptoms from your narrative...',
          data: { symptomCount: 0, symptoms: [] },
        } as PipelineProgress])
        setProgress(2)

        // Reuse the Review step's parse when it covers exactly this input;
        // otherwise (clarifications added since, or nothing saved) parse now.
        const reviewParse = readReviewParse(
          combinedNarrative,
          composeAge(parsedStep1.age, parsedStep1.ageUnit),
          parsedStep1.biologicalSex,
        )
        let parseData: any = reviewParse

        if (!reviewParse) {
          // Call parse-symptoms API. Uses the combined narrative so any
          // symptom-photo descriptions are part of the same extraction pass
          // as the written history.
          // Client-side timeout backstop: the server route bounds itself with
          // per-attempt timeouts + retries, but a dropped connection between
          // the browser and Vercel could otherwise leave this hanging with the
          // loading screen spinning and no error. AbortSignal.timeout turns
          // that into the friendly "timed out" screen instead. 300s matches the
          // route's maxDuration so we never abort a legitimately-retrying call.
          const parseResponse = await fetch("/api/parse-symptoms", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: combinedNarrative,
              patientAge: composeAge(parsedStep1.age, parsedStep1.ageUnit),
              patientSex: parsedStep1.biologicalSex,
            }),
            signal: AbortSignal.timeout(300_000),
          })

          parseData = await parseResponse.json().catch(() => null)

          if (!parseResponse.ok) {
            const detail = parseData?.error || parseResponse.statusText || `HTTP ${parseResponse.status}`
            throw new Error(`Symptom parsing failed: ${detail}`)
          }
        }

        if (!parseData || parseData.error || !parseData.symptoms?.length) {
          throw new Error(parseData?.error || "No symptoms could be extracted from your description.")
        }

        // Map each parsed symptom to UMLS concepts. A reused Review parse
        // carries its mappings; only entries that failed there are retried.
        setProgress(5)
        const mappedResults = await Promise.all(
          parseData.symptoms.map((symptom: any, i: number) => {
            const saved = reviewParse?.mapped[i]
            return saved && !saved.mappingError ? saved : mapSingleSymptom(symptom)
          })
        )

        // Build pre-triage display data
        const preExtracted = mappedResults.map((s) => {
          const concept = s.selectedConcept || null
          const code = concept?.cui || null
          const codeSystem: 'SNOMED' | 'UMLS CUI' | null = concept?.cui ? 'UMLS CUI' : null
          return {
            originalPhrase: s.originalPhrase,
            medicalTerm: s.medicalTerm,
            code,
            codeSystem,
          }
        }).filter((s) => s.medicalTerm)

        setPreTriageSymptoms(preExtracted)

        // Store mapped symptoms in localStorage for consistency
        localStorage.setItem("mappedSymptoms", JSON.stringify(mappedResults))

        // Emit extraction-complete event
        setPipelineEvents([{
          stage: 'extraction-complete',
          stageNumber: 0,
          totalStages: 7,
          percentage: 10,
          detail: `Extracted ${preExtracted.length} symptoms with UMLS mappings`,
          data: { symptomCount: preExtracted.length, symptoms: preExtracted },
        } as PipelineProgress])
        setProgress(10)

        // Build symptoms array for pipeline payload
        const symptoms = mappedResults.map((s) => ({
          originalPhrase: s.originalPhrase,
          originalText: s.originalPhrase,
          text: s.originalPhrase,
          medicalTerm: s.medicalTerm,
          selectedConcept: s.selectedConcept,
          category: s.category,
          bodyPart: s.bodyPart,
          severity: s.severity,
        }))

        // Labs are now collected on step-3 (was: step-2 in the legacy flow).
        // Tolerate legacy step2Data.labResults so drafts started before the
        // restructure still submit cleanly.
        const labResults = Array.isArray(parsedStep3.labResults) && parsedStep3.labResults.length > 0
          ? parsedStep3.labResults
          : (Array.isArray(parsedStep2.labResults) ? parsedStep2.labResults : [])

        const analysisPayload = {
          demographics: {
            age: composeAge(parsedStep1.age, parsedStep1.ageUnit),
            sex: parsedStep1.biologicalSex,
          },
          chiefComplaint: {
            // Use the combined narrative so the pipeline sees the same text
            // we parsed symptoms from. Includes photo descriptions.
            description: combinedNarrative,
            // Timeline + severity now live on step-2 (history). Fall back
            // to step-5 for drafts that crossed the migration boundary.
            duration:
              parsedStep2.mainSymptomStart ||
              parsedStep5.mainSymptomStart ||
              undefined,
            bodyRegions: [],
            severity:
              parsedStep2.severity ?? parsedStep5.severity ?? 5,
          },
          symptoms,
          // parse-symptoms now returns excludedFindings as full objects; map
          // each to a clinical term string for the pipeline. Tolerate legacy
          // string entries for backward compatibility.
          excludedFindings: Array.isArray(parseData.excludedFindings)
            ? parseData.excludedFindings
                .map((e: any) => {
                  if (typeof e === "string") return e.trim()
                  if (e && typeof e === "object") return (e.medicalTerm || e.originalPhrase || "").toString().trim()
                  return ""
                })
                .filter((s: string) => s.length > 0)
            : [],
          labResults,
          // patient-theory question was removed from the form; legacy drafts
          // that filled it before the removal still surface through to the
          // pipeline so we don't drop their input.
          patientHypothesis: parsedStep2.noIdea ? null : parsedStep2.patientHypothesis || null,
          medicalHistory: {
            currentMedications: [],
            pastMedicalHistory: [],
            familyHistory: [],
            recentTests: [],
            medicalCare: "",
            testingHistory: [],
          },
          familyHistory: [],
          symptomPatterns: null,
        }

        const startTime = Date.now()

        // Persist the patient case upfront so the resume-from-KV path
        // can reuse it if the SSE connection dies (e.g., mobile suspend).
        // The analysisRequestId + startedAt are saved as soon as the first
        // SSE event arrives (every event carries the requestId).
        // BEFORE making the request — check if we have a recent pending
        // analysis from a prior tab visit that died mid-flight (mobile
        // suspended, user closed and reopened, etc.). If so, try the
        // resume path instead of starting a duplicate analysis.
        // Read the prior markers BEFORE overwriting pendingAnalysisStartedAt
        // below — otherwise a stale requestId always looks fresh and we
        // silently poll a dead run for 14 minutes.
        const priorRequestId = sessionStorage.getItem("pendingAnalysisRequestId")
        const priorStartedAt = parseInt(
          sessionStorage.getItem("pendingAnalysisStartedAt") || "0",
          10,
        )
        sessionStorage.setItem("analysisPatientCase", JSON.stringify(analysisPayload))
        sessionStorage.setItem("pendingAnalysisStartedAt", String(startTime))

        if (priorRequestId && priorStartedAt && Date.now() - priorStartedAt < 14 * 60 * 1000) {
          setPipelineEvents((prev) => [
            ...prev,
            {
              stage: "heartbeat",
              stageNumber: 0,
              totalStages: 7,
              percentage: 10,
              detail: "Checking on your previous analysis before starting a new one…",
              data: null,
            } as any,
          ])
          const resumed = await tryResumeFromKv(priorRequestId, priorStartedAt, abortControllerRef)
          if (resumed && !abortControllerRef.current?.signal.aborted) {
            handleAnalysisResult(
              resumed.analysisResult,
              priorStartedAt,
              parsedStep1,
              parsedStep2,
              analysisPayload,
              router,
            )
            return
          }
          // Resume failed or timed out — fall through to a fresh analysis.
          // Clear stale markers so the next run starts clean.
          sessionStorage.removeItem("pendingAnalysisRequestId")
        }

        const abortController = new AbortController()
        abortControllerRef.current = abortController

        const response = await fetch("/api/analyze-patient-v2", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // visitSource is kept with the run's request details, not with the case.
          body: JSON.stringify({ ...analysisPayload, visitSource: visitSource() }),
          signal: abortController.signal,
        })

        if (!response.ok) {
          const errorBody = await response.text()
          let errorMessage = `Analysis failed: ${response.statusText}`
          try {
            const parsed = JSON.parse(errorBody)
            if (parsed.error) errorMessage = parsed.error
            if (parsed.retryAfter) errorMessage += ` (retry in ${parsed.retryAfter}s)`
          } catch {
            // keep default
          }
          throw new Error(errorMessage)
        }

        const reader = response.body!.getReader()
        const decoder = new TextDecoder()
        let buffer = ""

        // Stall watchdog: the server emits events at least every ~90s (the Claude
        // finalizer is the longest silent stretch, measured at 92s), so
        // prolonged silence means the connection died without closing (mobile
        // tab suspend, proxy drop). Without this, reader.read() can hang
        // forever and the loading screen freezes. Throwing routes us into the
        // resume-from-KV path below, which picks up the server-side result.
        const STALL_MS = 180_000
        while (true) {
          let stallTimer: ReturnType<typeof setTimeout> | undefined
          const { done, value } = await Promise.race([
            reader.read(),
            new Promise<never>((_, reject) => {
              stallTimer = setTimeout(() => {
                reader.cancel().catch(() => undefined)
                reject(new Error("Analysis connection stalled (timed out waiting for progress)"))
              }, STALL_MS)
            }),
          ]).finally(() => clearTimeout(stallTimer))
          if (done) break

          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split("\n\n")
          buffer = lines.pop() || ""

          for (const chunk of lines) {
            const dataLine = chunk.trim()
            if (!dataLine.startsWith("data: ")) continue

            const jsonStr = dataLine.slice(6)
            let event: any
            try {
              event = JSON.parse(jsonStr)
            } catch {
              continue
            }

            // Every SSE event carries the requestId — capture and persist
            // it the first time we see it so the resume-from-KV path can
            // poll for the result if the connection later dies. Persist to
            // BOTH sessionStorage (same-tab reconnect) and localStorage (a
            // reopened tab / new session after a full close).
            if (event.requestId && !sessionStorage.getItem("pendingAnalysisRequestId")) {
              sessionStorage.setItem("pendingAnalysisRequestId", event.requestId)
              writePendingRun(event.requestId, startTime)
            }

            if (event.type === "progress") {
              const progressEvent: PipelineProgress = {
                stage: event.stage,
                stageNumber: event.stageNumber,
                totalStages: event.totalStages,
                percentage: event.percentage,
                detail: event.detail,
                data: event.data,
              } as PipelineProgress

              setPipelineEvents((prev) => [...prev, progressEvent])
              setProgress(event.percentage)
            } else if (event.type === "log") {
              // "tool(query) → n" lines: one per medical reference a specialist checked.
              const who = /^specialist-v\d+-(.+)$/.exec(event.agent || "")?.[1]
              const n = event.phase === "TOOLS" && typeof event.message === "string" ? (event.message.match(/\) → /g) || []).length : 0
              if (who && n > 0) setLookups((prev) => ({ ...prev, [who]: (prev[who] || 0) + n }))
            } else if (event.type === "result") {
              if (!event.success || !event.analysis) {
                throw new Error("Invalid analysis result from pipeline")
              }
              handleAnalysisResult(
                event.analysis,
                startTime,
                parsedStep1,
                parsedStep2,
                analysisPayload,
                router,
              )
              return
            } else if (event.type === "error") {
              throw new Error(event.error || "Pipeline error")
            }
          }
        }

        throw new Error("Analysis stream ended without a result")
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return

        // Before showing "Analysis failed" — the SSE may have died
        // because mobile suspended the tab while the pipeline kept
        // running server-side. Check whether KV has the result.
        const pendingId = sessionStorage.getItem("pendingAnalysisRequestId")
        const pendingAt = parseInt(
          sessionStorage.getItem("pendingAnalysisStartedAt") || "0",
          10,
        )
        if (pendingId && pendingAt && Date.now() - pendingAt < 14 * 60 * 1000) {
          setPipelineEvents((prev) => [
            ...prev,
            {
              stage: "heartbeat",
              stageNumber: 0,
              totalStages: 7,
              percentage: Math.max(0, Math.min(95, Math.round(((Date.now() - pendingAt) / (10 * 60_000)) * 100))),
              detail: "Reconnecting — checking whether your analysis completed in the background…",
              data: null,
            } as any,
          ])
          const resumed = await tryResumeFromKv(pendingId, pendingAt, abortControllerRef)
          if (resumed && !abortControllerRef.current?.signal.aborted) {
            handleAnalysisResult(
              resumed.analysisResult,
              pendingAt,
              JSON.parse(localStorage.getItem("step1Data") || "{}"),
              JSON.parse(localStorage.getItem("step2Data") || "{}"),
              JSON.parse(sessionStorage.getItem("analysisPatientCase") || "{}"),
              router,
            )
            return
          }
        }

        // Route the caught error through Sentry so we get visibility on
        // failures the pipeline handled but the user still bounced off.
        // Without this, only unhandled throws in API routes surface —
        // errors caught by the friendly-message translator below stay
        // invisible until a user complains.
        try {
          const sentryErr =
            err instanceof Error ? err : new Error(String(err ?? "Analysis failed"))
          const { captureException, withScope } = await import("@sentry/nextjs")
          withScope((scope) => {
            scope.setTag("surface", "analysis-page")
            scope.setLevel("error")
            captureException(sentryErr)
          })
        } catch {
          // Sentry not available (DSN unset in dev) — silent, no user impact.
        }

        clearPendingRun()
        setError(err instanceof Error ? err.message : "Analysis failed")
        setProgress(0)
      }
    }

    startAnalysis()

    return () => {
      abortControllerRef.current?.abort()
    }
  }, [router])

  if (error) {
    // Translate internal pipeline tags to friendly user-facing copy. The
    // raw error names a specific stage (e.g. "synthesizer.bad_output",
    // "Anthropic API error 529"); the user gets a clear next-step
    // instead. The internal id stays visible as a tiny error code so
    // support can correlate logs.
    const friendly = (() => {
      const m = (error || "").toLowerCase()
      if (m.includes("synthesizer.bad_output") || m.includes("evaluator.bad_output") || m.includes("finalizer.bad_output")) {
        return {
          headline: "We hit a snag in the diagnostic synthesis",
          detail:
            "Our reasoning model returned a response we couldn't parse. This happens occasionally with complex cases. Your information is still in your browser — just click Start Over to try again. If it keeps failing, please share what you entered (or a few words about it) so we can debug.",
          code: "SYNTH_NONCONFORM",
        }
      }
      if (m.includes("anthropic api error 5") || m.includes("openai") || m.includes("503") || m.includes("overload")) {
        return {
          headline: "An AI model was temporarily unavailable",
          detail:
            "One of the language models the pipeline calls is overloaded right now. Wait a minute and try again — your input is still saved in your browser.",
          code: "UPSTREAM_OVERLOAD",
        }
      }
      if (m.includes("timeout") || m.includes("timed out") || m.includes("aborted")) {
        return {
          headline: "Analysis timed out",
          detail:
            "The pipeline took longer than expected and we had to stop it. This happens on cases with very long histories or transient slowdowns. Try again — most retries succeed.",
          code: "TIMEOUT",
        }
      }
      if (m.includes("at least one symptom") || m.includes("symptoms:")) {
        return {
          headline: "We couldn't extract any symptoms",
          detail:
            "The symptom-parsing step couldn't identify clinical findings in your description. Click Start Over and try rephrasing with specific symptoms (e.g., \"chronic fatigue, joint pain since 2019\").",
          code: "NO_SYMPTOMS",
        }
      }
      if (m.includes("description too short") || m.includes("symptom description")) {
        return {
          headline: "Your description was too short",
          detail:
            "We need at least a couple of sentences to identify what to look for. Go back to \"Your history\" and add more detail — what symptoms you have, when they started, how they've changed.",
          code: "TOO_SHORT",
        }
      }
      if (m.includes("budget") || m.includes("cost")) {
        return {
          headline: "This analysis hit the cost cap",
          detail:
            "We cap the per-analysis spend during beta. Your case may be unusually complex. Try simplifying the description or splitting it into two analyses.",
          code: "BUDGET_CAP",
        }
      }
      return {
        headline: "Analysis didn't complete",
        detail:
          "Something went wrong while processing your case. Your information is still in your browser — click Start Over to try again. If it keeps failing, the issue may be on our side; please try again later.",
        code: "GENERIC",
      }
    })()

    return (
      <div className="min-h-screen bg-[#f5f0eb] flex items-center justify-center p-4">
        <div className="text-center max-w-md">
          <div className="text-red-600 text-xl font-semibold mb-4">{friendly.headline}</div>
          <p className="text-gray-700 mb-6 leading-relaxed">{friendly.detail}</p>
          <button
            onClick={() => router.push("/step-2")}
            className="px-6 py-3 bg-[#8b2500] text-white rounded-none hover:bg-[#6d1d00] transition-colors"
          >
            Edit your story & retry
          </button>
          <div className="mt-4 flex flex-col items-center gap-1 text-[10px] text-gray-400">
            <span>Error code: {friendly.code}</span>
            <span className="font-mono break-all max-w-xs">{error.slice(0, 200)}</span>
          </div>
        </div>
      </div>
    )
  }

  // The result is ready and the visitor has no login: offer to keep it, with a small way past.
  if (resultReady && me && !me.signedIn) {
    return (
      <div className="min-h-screen bg-[#f5f0eb] px-4 py-10 sm:py-16">
        <div className="max-w-lg mx-auto">
          <p className="text-center text-sm font-semibold uppercase tracking-wider text-[#1a7f4b]">Analysis complete</p>
          <h1 className="mt-2 text-center font-serif text-3xl sm:text-4xl font-bold text-gray-900">Your result is ready</h1>
          <SaveCard
            source="gate"
            className="mt-6"
            heading="Save it before you look"
            intro={<WhySave />}
            onDone={() => router.push("/results/analysis")}
          />
          <p className="mt-5 text-center">
            <button
              onClick={() => {
                countStep("skipped")
                router.push("/results/analysis")
              }}
              className="text-sm text-gray-600 underline hover:text-[#8b2500]"
            >
              See result without saving
            </button>
          </p>
        </div>
      </div>
    )
  }

  return (
    <>
      <TestUserGroundTruthBanner />
      <AnalysisProgress
        events={pipelineEvents}
        lookups={lookups}
        interviewPanel={interviewPanel}
        aside={
          me === null ? null : me.signedIn ? (
            <p className="bg-white border border-[#d4c5b0] px-4 py-3 text-sm text-gray-800">
              Signed in as <span className="font-semibold break-words">{me.account?.email}</span>. This report will be
              saved to your account when it is ready.
            </p>
          ) : null
        }
      />
    </>
  )
}
