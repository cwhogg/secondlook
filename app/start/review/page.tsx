"use client"

/**
 * "What we understood": the last screen before the analysis.
 *
 * The history written up from the interview is read by the existing reader
 * (/api/parse-symptoms, unchanged) and each finding is given its standard
 * code (/api/umls-search, unchanged). The visitor sees the result as a formal
 * list, can mark a row wrong or add what is missing, gives the full consent,
 * and starts the analysis. The reading is saved where the analysis page looks
 * for it, so the list reviewed here is the list that is analysed.
 *
 * Also used when "Update my analysis" in the assistant sends someone back
 * through a check of their fuller history.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Loader2 } from "lucide-react"
import { trackEvent } from "@/lib/session-tracker"
import { mapSingleSymptom } from "@/lib/symptom-parser"
import { composeAge } from "@/lib/age"
import { btn, btnGhost, InterviewShell } from "@/components/interview/parts"

// The consent wording is the one already in use; see CONSENT_TEXTS in app/api/consent/route.ts.
const CONSENT_VERSION = "2026-12-05-accounts-v3"
const CORRECTIONS_MAX = 2000

interface Row {
  term: string
  code: string | null
  from: string
}

const termOf = (raw: any, mapped: any) => mapped?.medicalTerm || raw?.medicalTerm || raw?.originalPhrase || raw?.text || ""
const fromOf = (raw: any, mapped: any) => mapped?.originalPhrase || raw?.originalPhrase || raw?.text || ""

/**
 * One row per finding for the list: the same finding read from two places
 * (the same code, or the same term) is shown once with both sources. Only
 * the display is merged; the analysis receives the reading as it is.
 */
function mergeRows(rows: Row[]): Row[] {
  const out: Row[] = []
  for (const r of rows) {
    if (!r.term) continue
    const term = r.term.charAt(0).toUpperCase() + r.term.slice(1)
    const same = out.find((o) => (r.code && o.code === r.code) || o.term.toLowerCase() === term.toLowerCase())
    if (!same) out.push({ ...r, term })
    else if (r.from && !same.from.includes(r.from) && same.from.split("” · “").length < 2) same.from = same.from ? `${same.from}” · “${r.from}` : r.from
  }
  return out
}

export default function ReviewPage() {
  const router = useRouter()
  const [reading, setReading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reported, setReported] = useState<Row[]>([])
  const [absent, setAbsent] = useState<Row[]>([])
  const [unknown, setUnknown] = useState<string[]>([])
  const [labCount, setLabCount] = useState(0)
  const [wrong, setWrong] = useState<Set<string>>(new Set())
  const [missing, setMissing] = useState("")
  const [applied, setApplied] = useState("")
  const [consent, setConsent] = useState(false)
  const [needConsent, setNeedConsent] = useState(false)
  const inputs = useRef<{ history: string; age: string; sex: string } | null>(null)

  /** Reads the history (with any corrections) and saves the reading for the analysis page. */
  const read = useCallback(async (corrections: string) => {
    const base = inputs.current
    if (!base) return
    setReading(true)
    setError(null)
    // The same text the analysis page builds: the history, then the added notes.
    const text = corrections ? `${base.history}${base.history.trim() ? "\n\n" : ""}${corrections}` : base.history
    try {
      const res = await fetch("/api/parse-symptoms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, patientAge: base.age, patientSex: base.sex }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data) throw new Error(data?.error || `We could not read your history (${res.status}).`)
      const rawSymptoms: any[] = Array.isArray(data.symptoms) ? data.symptoms : []
      const rawAbsent: any[] = Array.isArray(data.excludedFindings) ? data.excludedFindings : []
      const code = (s: any) => mapSingleSymptom(s).catch(() => null)
      const [mapped, mappedAbsent] = await Promise.all([Promise.all(rawSymptoms.map(code)), Promise.all(rawAbsent.map((e) => (typeof e === "string" ? null : code(e))))])
      setReported(mergeRows(rawSymptoms.map((s, i) => ({ term: termOf(s, mapped[i]), code: mapped[i]?.selectedConcept?.cui || null, from: fromOf(s, mapped[i]) }))))
      setAbsent(
        mergeRows(
          rawAbsent.map((e, i) => (typeof e === "string" ? { term: e, code: null, from: "" } : { term: termOf(e, mappedAbsent[i]), code: mappedAbsent[i]?.selectedConcept?.cui || null, from: fromOf(e, mappedAbsent[i]) })),
        ),
      )
      localStorage.setItem("step5Data", JSON.stringify({ clarifications: corrections }))
      localStorage.setItem(
        "step5PreviewParse",
        JSON.stringify({ symptoms: rawSymptoms, excludedFindings: rawAbsent, combinedNarrative: text, patientAge: base.age, patientSex: base.sex, mapped }),
      )
      localStorage.setItem("mappedSymptoms", JSON.stringify(mapped.filter((m) => m !== null)))
      localStorage.setItem("extractedSymptomCount", String(rawSymptoms.length))
      setApplied(corrections)
      setWrong(new Set())
      setMissing("")
    } catch (err: any) {
      setError(err?.message || "We could not read your history.")
    } finally {
      setReading(false)
    }
  }, [])

  useEffect(() => {
    trackEvent("step-view", { step: 4 })
    try {
      const s1 = JSON.parse(localStorage.getItem("step1Data") || "null")
      const s2 = JSON.parse(localStorage.getItem("step2Data") || "null")
      const s3 = JSON.parse(localStorage.getItem("step3Data") || "null")
      if (!s1?.age || !s1?.biologicalSex || !s2?.primaryConcern) {
        router.replace("/start")
        return
      }
      inputs.current = { history: s2.primaryConcern, age: composeAge(s1.age, s1.ageUnit), sex: s1.biologicalSex }
      setLabCount(Array.isArray(s3?.labResults) ? s3.labResults.length : 0)
      const u = JSON.parse(localStorage.getItem("sl_interview_unknown") || "[]")
      setUnknown(Array.isArray(u) ? u.filter((x: unknown): x is string => typeof x === "string").slice(0, 12) : [])
      const saved = JSON.parse(localStorage.getItem("step5Data") || "null")
      void read(typeof saved?.clarifications === "string" ? saved.clarifications : "")
    } catch {
      router.replace("/start")
    }
  }, [read, router])

  // What the visitor has marked or added since the list was last read, as text for the history.
  const pending = [
    ...[...reported, ...absent].filter((r) => wrong.has(r.term)).map((r) => `Correction: this is not right: ${r.from ? `"${r.from}" (${r.term})` : r.term}.`),
    missing.trim() ? `Also: ${missing.trim()}` : "",
  ]
    .filter(Boolean)
    .join(" ")
  const corrections = [applied, pending].filter(Boolean).join(" ").slice(0, CORRECTIONS_MAX)

  function start() {
    if (!consent) {
      setNeedConsent(true)
      return
    }
    // Corrections not yet read are still carried: the analysis reads the history again when they differ.
    localStorage.setItem("step5Data", JSON.stringify({ clarifications: corrections }))
    const agreed = { consentAnalysis: true, consentNotSubstitute: true, consentAccurate: true }
    localStorage.setItem("step6Data", JSON.stringify(agreed))
    try {
      const sessionId = localStorage.getItem("sl_session_id")
      void fetch("/api/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({ consentVersion: CONSENT_VERSION, method: "checkbox+clickwrap", sessionId, agreed }),
      }).catch(() => undefined)
    } catch {
      /* consent logging never blocks the start */
    }
    trackEvent("step-complete", {
      step: 4,
      form: { symptoms: reported.slice(0, 40).map((r) => ({ originalPhrase: r.from || r.term, medicalTerm: r.term })), hasClarifications: corrections.length > 0 },
    })
    try {
      // Tells the analysis screen that this run follows an interview, so it can say if the panel differs.
      if (JSON.parse(localStorage.getItem("sl_interview") || "null")?.finished) sessionStorage.setItem("sl_from_interview", "1")
      else sessionStorage.removeItem("sl_from_interview")
    } catch {
      /* ignore */
    }
    trackEvent("step-complete", { step: 5 })
    trackEvent("analysis-start", { step: 6, data: { consentVersion: CONSENT_VERSION, consentMethod: "checkbox+clickwrap", consent: agreed, intake: "interview" } })
    router.push("/analysis")
  }

  const toggle = (term: string) =>
    setWrong((prev) => {
      const next = new Set(prev)
      if (next.has(term)) next.delete(term)
      else next.add(term)
      return next
    })

  const section = (title: string, rows: Row[]) =>
    rows.length > 0 && (
      <>
        <h2 className="border-t border-[#d4c5b0] bg-[#faf6f0] px-4 py-1.5 font-sans text-[11px] font-semibold uppercase tracking-[0.07em] text-[#8b2500] first:border-t-0">
          {title} · {rows.length}
        </h2>
        {rows.map((r) => {
          const marked = wrong.has(r.term)
          return (
            <button key={`${title}-${r.term}`} type="button" onClick={() => toggle(r.term)} aria-pressed={marked} className="grid w-full grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-t border-[#eee6da] px-4 py-2.5 text-left hover:bg-[#faf6f0]">
              <span className={`font-serif-body text-[15px] font-semibold ${marked ? "text-[#a3988a] line-through" : "text-[#1a1a1a]"}`}>{r.term}</span>
              <span className={`self-center font-mono text-[11px] ${marked ? "font-sans font-semibold text-[#8b2500]" : "text-[#5a5a5a]"}`}>{marked ? "Marked wrong" : r.code ? `UMLS ${r.code}` : "no code"}</span>
              {r.from && <span className={`col-span-2 font-sans text-[13px] ${marked ? "text-[#a3988a] line-through" : "text-[#5a5a5a]"}`}>From: “{r.from}”</span>}
            </button>
          )
        })}
      </>
    )

  return (
    <InterviewShell progress="Check before the analysis">
      <h1 className="font-serif-body text-[1.35rem] font-semibold leading-snug text-[#1a1a1a]">What we understood</h1>
      <p className="font-serif-body text-[15px] leading-relaxed text-[#5a5a5a]">This is what your AI specialists will work from, in medical terms with their standard codes. Tap anything that is wrong.</p>

      {reading ? (
        <p className="flex items-center gap-2 border border-[#d4c5b0] bg-white px-4 py-4 font-sans text-sm text-[#5a5a5a]" role="status">
          <Loader2 className="h-4 w-4 animate-spin text-[#8b2500] motion-reduce:animate-none" /> Putting what you told us into medical terms…
        </p>
      ) : error ? (
        <>
          <p className="border border-[#d9a08e] bg-[#fdf1ed] px-3 py-2 font-sans text-sm text-[#6d2010]" role="alert">
            {error}
          </p>
          <button type="button" className={btnGhost} onClick={() => void read(applied)}>
            Try again
          </button>
        </>
      ) : (
        <>
          <section className="border border-[#d4c5b0] bg-white">
            {section("Symptoms and findings", reported)}
            {section("You told us you don’t have", absent)}
            {labCount > 0 && (
              <>
                <h2 className="border-t border-[#d4c5b0] bg-[#faf6f0] px-4 py-1.5 font-sans text-[11px] font-semibold uppercase tracking-[0.07em] text-[#8b2500]">From your documents · {labCount} lab value{labCount > 1 ? "s" : ""}</h2>
                <p className="border-t border-[#eee6da] px-4 py-2.5 font-sans text-[13px] text-[#5a5a5a]">Read from your documents and included as they are.</p>
              </>
            )}
            {unknown.length > 0 && (
              <>
                <h2 className="border-t border-[#d4c5b0] bg-[#faf6f0] px-4 py-1.5 font-sans text-[11px] font-semibold uppercase tracking-[0.07em] text-[#8b2500]">Still unknown · {unknown.length}</h2>
                {unknown.map((u) => (
                  <p key={u} className="border-t border-[#eee6da] px-4 py-2.5 font-sans text-[13px] text-[#1a1a1a]">
                    {u}
                  </p>
                ))}
              </>
            )}
          </section>
          {reported.length === 0 && <p className="font-sans text-sm text-[#6d2010]">We could not find any symptoms in what you told us. Add what is happening in the box below.</p>}

          <label className="block">
            <span className="sr-only">Anything missing</span>
            <textarea
              rows={2}
              maxLength={CORRECTIONS_MAX}
              value={missing}
              onChange={(e) => setMissing(e.target.value)}
              placeholder="Anything missing? Add it here (optional)"
              className="block w-full resize-none rounded-none border border-[#d4c5b0] bg-white px-3 py-2.5 font-serif-body text-[15px] leading-relaxed text-[#1a1a1a] placeholder:text-[#94897b] focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[#8b2500]"
            />
          </label>
          {pending && (
            <button type="button" className={btnGhost} onClick={() => void read(corrections)}>
              Update the list with my changes
            </button>
          )}

          <label className={`flex cursor-pointer items-start gap-3 border-2 bg-white p-3 font-sans text-[13px] leading-relaxed text-[#1a1a1a] ${needConsent && !consent ? "border-red-400 bg-red-50" : consent ? "border-[#8b2500]" : "border-[#d4c5b0]"}`}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#8b2500]" />
            <span>
              I consent to AI analysis of the information I provided. My symptom narrative will be processed by OpenAI and Anthropic language models. It is stored for up to 90 days, or, if I create a login, in my account until I delete it. See the{" "}
              <Link href="/legal/privacy" className="text-[#8b2500] underline" target="_blank">
                Privacy Policy
              </Link>{" "}
              for what we store, where, and for how long.
            </span>
          </label>
          {needConsent && !consent && <p className="-mt-2 font-sans text-sm text-red-700">Please tick the box to consent to AI analysis.</p>}

          <button type="button" data-primary-cta className={btn} onClick={start}>
            Start my analysis
          </button>
          <p className="font-sans text-xs leading-relaxed text-[#5a5a5a]">
            By clicking <strong>Start my analysis</strong>, you confirm you are 18 or older, that the information you entered is accurate and that you are authorized to submit it (about yourself, or about someone you legally represent), and you understand
            that SecondLook is an educational research preview &mdash; <strong>not a medical device</strong>, not a substitute for evaluation, diagnosis, or treatment by a licensed clinician, and does not create a clinician&ndash;patient relationship. See
            our{" "}
            <Link href="/legal/terms" className="text-[#8b2500] underline" target="_blank">
              Terms of Use
            </Link>{" "}
            and{" "}
            <Link href="/legal/privacy" className="text-[#8b2500] underline" target="_blank">
              Privacy Policy
            </Link>
            .
          </p>
        </>
      )}
    </InterviewShell>
  )
}
