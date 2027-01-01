"use client"

import { UsefulQuestion } from "@/components/useful-question"
import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, ArrowRight, Brain, Activity, AlertTriangle, Sparkles, ChevronDown, ChevronUp } from "lucide-react"
import { startNewAnalysis } from "@/lib/results/start-new-analysis"
import { TestUserGroundTruthBanner } from "@/components/test-user-ground-truth-banner"
import { IntegrativeCTACard } from "@/components/integrative-cta-card"
import { relatedGroups, type RelatedGroup } from "@/lib/results/related-groups"
import { CommonExplanationsCard } from "@/components/common-explanations-card"
import { SourcedFindingsCard } from "@/components/sourced-findings-card"
import type { CommonExplanationsBlock, SourcedFindings } from "@/lib/types"
import { AskAbout, AssistantStrip } from "@/components/assistant/ask-about"

interface FamilyEnrichmentData {
  familyName: string
  totalSubtypes: number
  topDiagnosisInFamily: string
  differentiatingTest: {
    modality: string
    modalityLabel: string
    perSubtype: Array<{
      diseaseName: string
      uniqueFindings: string[]
    }>
  } | null
}

interface AnalysisData {
  timestamp: string
  status: string
  conditions: Array<{
    name: string
    confidence: number
    severity: string
    icdCode: string
    description: string
    symptoms: string[]
    riskFactors: string[]
    recommendations: string[]
    expansionSource?: 'family' | 'variant'
    /** The pipeline's own name, when the card shows a longer display name. */
    canonicalName?: string
  }>
  recommendations: {
    immediateActions: string[]
    specialists: string[]
    tests: string[]
    lifestyle: string[]
  }
  metadata: {
    totalConditions: number
    rareDiseasesCount: number
    avgConfidence: number
    complexConditionsCount: number
  }
  familyEnrichments?: FamilyEnrichmentData[]
}

interface LowConfidenceWarning {
  triggered: boolean
  reasons: Array<'all-top-5-below-40' | 'weak-consensus' | 'low-reliability'>
  highestTopScore: number
}

export default function AnalysisResultsPage() {
  const router = useRouter()
  const [analysisData, setAnalysisData] = useState<AnalysisData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [hasClarifyingQuestions, setHasClarifyingQuestions] = useState(false)
  const [lowConfidence, setLowConfidence] = useState<LowConfidenceWarning | null>(null)
  // Common explanations — only present when one fits better than the
  // top-ranked diagnosis (the pipeline withholds it otherwise).
  const [commonBlock, setCommonBlock] = useState<CommonExplanationsBlock | null>(null)
  // Conditions the pipeline says share one presentation. Display only: the
  // list, its order and its scores are untouched (lib/results/related-groups.ts).
  const [groups, setGroups] = useState<RelatedGroup[]>([])
  // "What published sources say" — absent unless the lookup step produced checked statements.
  const [sourced, setSourced] = useState<SourcedFindings | null>(null)
  // Track which diagnosis cards are expanded. Default: only the top diagnosis
  // (index 0) is open so the list stays compact but the user sees the most
  // important condition immediately.
  const [expandedIndexes, setExpandedIndexes] = useState<Set<number>>(() => new Set([0]))
  const [clinicalRequestId, setClinicalRequestId] = useState<string>("")
  const [integrativeOptIn, setIntegrativeOptIn] = useState(false)
  // The short ranked list at the top: five rows until "show all" is pressed.
  const [listAll, setListAll] = useState(false)
  // From that list: open a condition's card and bring it into view.
  const openCondition = (idx: number) => {
    setExpandedIndexes((prev) => new Set(prev).add(idx))
    requestAnimationFrame(() => document.getElementById(`condition-${idx}`)?.scrollIntoView({ behavior: "smooth", block: "start" }))
  }
  const toggleExpanded = (idx: number) => {
    setExpandedIndexes((prev) => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx)
      else next.add(idx)
      return next
    })
  }

  useEffect(() => {
    // Results are stored in sessionStorage by the ExpertAnalysisResults component
    // Also capture the clinical requestId — needed by the integrative CTA below.
    const storedRequestId =
      sessionStorage.getItem("clinicalRequestId") ||
      sessionStorage.getItem("pendingAnalysisRequestId") ||
      ""
    if (storedRequestId) setClinicalRequestId(storedRequestId)
    // Review-step order-bump opt-in → auto-run the integrative panel below.
    try {
      setIntegrativeOptIn(localStorage.getItem("integrativeOptIn") === "true")
    } catch {
      /* ignore */
    }
    const data = sessionStorage.getItem("analysisResults")
    if (data) {
      try {
        const raw = JSON.parse(data)

        setHasClarifyingQuestions(
          Array.isArray(raw.clarifyingQuestions) && raw.clarifyingQuestions.length > 0
        )

        if (raw.lowConfidenceWarning?.triggered) {
          setLowConfidence(raw.lowConfidenceWarning)
        }
        if (Array.isArray(raw.commonExplanations?.shown) && raw.commonExplanations.shown.length > 0) {
          setCommonBlock(raw.commonExplanations)
        }
        if (raw.sourcedFindings?.statements?.length) setSourced(raw.sourcedFindings)

        // Transform API response format into the shape this page expects
        if (raw.differentialDiagnoses && !raw.conditions) {
          const conditions = (raw.differentialDiagnoses || []).map((d: any) => ({
            // Prefer the specialist-rich displayName (set at dedup time from
            // the richest variant); fall back to canonical diagnosis.
            name: d.displayName || d.diagnosis || "Unknown condition",
            confidence: (d.confidenceScore || 0) / 100,
            severity: d.confidenceScore >= 60 ? "high" : d.confidenceScore >= 30 ? "moderate" : "low",
            icdCode: d.icd10Code || "N/A",
            description: d.clinicalReasoning || d.typicalPresentation || "",
            symptoms: (d.supportingEvidence || []).map((e: any) =>
              typeof e === "string" ? e : e.finding || e.patientSymptom || JSON.stringify(e)
            ),
            riskFactors: (d.contradictoryEvidence || []).map((e: any) =>
              typeof e === "string" ? e : e.finding || e.patientSymptom || JSON.stringify(e)
            ),
            recommendations: [
              typeof d.diagnosticCriteria === "string"
                ? d.diagnosticCriteria
                : d.diagnosticCriteria?.criteriaName
                  ? `${d.diagnosticCriteria.criteriaName}: ${d.diagnosticCriteria.metCriteria}/${d.diagnosticCriteria.totalCriteria} criteria met (${d.diagnosticCriteria.fulfillmentPercentage}%)`
                  : null,
              d.specialistRequired ? `See specialist: ${d.specialistRequired}` : null,
            ].filter(Boolean),
            expansionSource: d.expansionSource,
            canonicalName: d.diagnosis || undefined,
          }))
          setGroups(relatedGroups(conditions, raw.differentialClusters))

          const rareCount = (raw.differentialDiagnoses || []).filter((d: any) => d.rareDisease).length
          const avgConf =
            conditions.length > 0
              ? conditions.reduce((sum: number, c: any) => sum + c.confidence, 0) / conditions.length
              : 0

          const transformed: AnalysisData = {
            timestamp: new Date().toISOString(),
            status: "complete",
            conditions,
            recommendations: {
              immediateActions: raw.nextSteps?.immediateActions || [],
              specialists: raw.nextSteps?.specialistReferrals || [],
              tests: (raw.recommendedTesting || []).map((t: any) => `${t.testName}: ${t.rationale}`),
              lifestyle: [],
            },
            metadata: {
              totalConditions: conditions.length,
              rareDiseasesCount: rareCount,
              avgConfidence: avgConf,
              complexConditionsCount: conditions.filter((c: any) => c.confidence < 0.5).length,
            },
            familyEnrichments: raw.familyEnrichments || undefined,
          }
          setAnalysisData(transformed)
        } else {
          // Already in the expected format
          setAnalysisData(raw)
        }
      } catch (error) {
        console.error("Error parsing analysis results:", error)
      }
    }
    setIsLoading(false)
  }, [])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#f5f0eb] flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#8b2500] mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading your analysis...</p>
        </div>
      </div>
    )
  }

  if (!analysisData) {
    return (
      <div className="min-h-screen bg-[#f5f0eb] flex items-center justify-center p-4">
        <div className="text-center max-w-md">
          <AlertTriangle className="h-12 w-12 text-amber-500 mx-auto mb-4" />
          <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-2">No Analysis Found</h2>
          <p className="text-sm sm:text-base text-gray-600 mb-6">
            We couldn't find your analysis results. Please complete the assessment first.
          </p>
          <button
            onClick={() => startNewAnalysis(router)}
            className="px-4 sm:px-6 py-2 sm:py-3 bg-[#8b2500] hover:bg-[#6d1d00] text-white rounded-none font-semibold transition-all text-sm sm:text-base"
          >
            Start Assessment
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#f5f0eb] pb-28 sm:pb-32">
      <TestUserGroundTruthBanner />
      {/* Header Section */}
      <div className="bg-[#8b2500] text-white py-5 sm:py-7 px-4 sm:px-6 lg:px-8">
        <div className="max-w-5xl mx-auto">
          <div className="mb-4">
            <Link href="/" className="text-white/80 hover:text-white text-sm font-medium transition-colors">
              SecondLook
            </Link>
          </div>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center space-x-3 sm:space-x-4">
              <div className="p-2 sm:p-3 bg-white/20 rounded-none sm:rounded-none backdrop-blur-sm">
                <Brain className="h-6 w-6 sm:h-8 sm:w-8" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold">Analysis Results</h1>
                <p className="text-sm sm:text-base text-[#c9a96e] mt-1">
                  From your five AI specialists: the rare and complex conditions that fit your case, in order
                </p>
              </div>
            </div>
          </div>

          {/* Kept short so the ranked list starts near the top of the screen. */}
          <p className="text-xs sm:text-sm text-white/75">Finished {new Date(analysisData.timestamp).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-6 sm:pb-8 md:pb-12">
        {/* Order of this page (owner, 2027-01-01): the warning when there is
            one, then the possible diagnoses, then everything that explains or
            adds to them. Nothing goes above the diagnoses except that warning. */}
        {/* Low-confidence warning banner */}
        {lowConfidence && (
          <div className="mb-6 sm:mb-8 bg-amber-50 border-l-4 border-amber-500 p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 sm:h-6 sm:w-6 text-amber-700 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="font-semibold text-amber-900 text-sm sm:text-base mb-1">
                  Confidence in these results is lower than usual
                </div>
                <p className="text-amber-900 text-xs sm:text-sm leading-relaxed">
                  Our system couldn't confidently match your symptoms to a specific diagnosis
                  {lowConfidence.reasons.includes('all-top-5-below-40') && (
                    <> (the top diagnosis scored {Math.round(lowConfidence.highestTopScore)}%)</>
                  )}
                  {lowConfidence.reasons.includes('weak-consensus') && (
                    <>{lowConfidence.reasons.includes('all-top-5-below-40') ? ' and the' : ', and the'} specialists disagreed with each other</>
                  )}
                  . The most useful next step is usually a consultation with a clinical geneticist, or applying to an academic undiagnosed-disease program — they have access to advanced tools (whole-exome / whole-genome sequencing, specialized testing) that can investigate further than this report can.
                </p>
                <p className="text-amber-800 text-xs mt-2">
                  Treat the diagnoses below as <em>directions to investigate</em>, not definitive answers.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* The possible diagnoses, by name and in order. Each row opens its full card below. */}
        {analysisData.conditions.length > 0 && (
          <section className="mb-4 sm:mb-5 border border-[#d4c5b0] border-t-2 border-t-[#8b2500] bg-white" aria-labelledby="ranked-list-title">
            <div className="px-4 pt-4 sm:px-6 sm:pt-5">
              <h2 id="ranked-list-title" className="font-serif text-xl sm:text-2xl text-gray-900 leading-snug">Your ranked list of possible diagnoses</h2>
              <p className="mt-1 text-sm text-gray-600">Most likely first. Each is a possibility to discuss and test, not a diagnosis. Choose one to read why it is on your list.</p>
            </div>
            <ol className="mt-3 border-t border-[#eee6da]">
              {analysisData.conditions.slice(0, listAll ? undefined : 5).map((condition, index) => (
                <li key={index} className="border-b border-[#eee6da] last:border-b-0">
                  <button type="button" onClick={() => openCondition(index)} className="grid w-full grid-cols-[1.75rem_1fr_auto] items-baseline gap-2 px-4 py-2.5 text-left hover:bg-[#faf6f0] sm:px-6">
                    <span className="font-sans text-sm font-semibold text-[#8b2500]">{index + 1}</span>
                    <span className={`min-w-0 text-[15px] sm:text-base text-gray-900 ${index === 0 ? "font-semibold" : ""}`}>{condition.name}</span>
                    <span className="font-sans text-sm tabular-nums text-gray-600">{Math.round(condition.confidence * 100)}%</span>
                  </button>
                </li>
              ))}
            </ol>
            {analysisData.conditions.length > 5 && (
              <button type="button" onClick={() => setListAll((v) => !v)} className="w-full border-t border-[#eee6da] px-4 py-2 text-left font-sans text-sm text-[#8b2500] underline underline-offset-2 hover:text-[#6d1d00] sm:px-6">
                {listAll ? "Show the first five" : `Show all ${analysisData.conditions.length}`}
              </button>
            )}
          </section>
        )}

        <AssistantStrip />

        {/* Common explanations — renders nothing unless one passed the gate */}
        <CommonExplanationsCard block={commonBlock} />

        {/* Closely related conditions: says which cards below go together and what separates them. */}
        {groups.map((g) => (
          <section
            key={g.name}
            aria-label="Closely related conditions"
            className="mb-4 sm:mb-6 border border-[#d4c5b0] border-l-4 border-l-[#8b2500] bg-white p-4 sm:p-5"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8b2500]">
              {g.members.length} of these conditions are closely related
            </p>
            <h2 className="mt-1 text-base sm:text-lg font-bold text-gray-900">{g.name}</h2>
            <p className="mt-2 text-sm text-gray-700 leading-relaxed">
              They can look the same from symptoms alone, so they appear as separate entries below. Read them as one
              group; tests are what tell them apart.
            </p>
            <ul className="mt-2 space-y-0.5 text-sm text-gray-900">
              {g.members.map((i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-[#8b2500]">&bull;</span>
                  <span>{analysisData.conditions[i].name}</span>
                </li>
              ))}
            </ul>
            {g.distinguishingTests.length > 0 && (
              <p className="mt-3 text-sm text-gray-700 leading-relaxed">
                <span className="font-semibold text-gray-900">What tells them apart:</span>{" "}
                {g.distinguishingTests.join("; ")}.
              </p>
            )}
          </section>
        ))}

        {/* Conditions List */}
        <div className="space-y-4 sm:space-y-6 md:space-y-8">
          {analysisData.conditions.map((condition, index) => {
            const isExpanded = expandedIndexes.has(index)
            const group = groups.find((g) => g.members.includes(index))
            return (
            <div
              key={index}
              id={`condition-${index}`}
              className={`scroll-mt-4 rounded-none border ${
                condition.expansionSource
                  ? "bg-gray-50 border-dashed border-gray-300"
                  : "bg-white border-gray-100"
              }`}
            >
              {/* Card header — clickable to expand/collapse */}
              <button
                type="button"
                onClick={() => toggleExpanded(index)}
                aria-expanded={isExpanded}
                aria-controls={`diagnosis-body-${index}`}
                className="w-full text-left p-5 md:p-6 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 hover:bg-[#faf6f0]/40 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <h3 className="text-lg sm:text-xl md:text-2xl font-bold text-gray-900 mb-2 leading-tight">{condition.name}</h3>
                  <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                    <span className="px-2 sm:px-3 py-1 bg-[#faf6f0] text-[#8b2500] rounded-none text-xs sm:text-sm font-medium">
                      {condition.icdCode}
                    </span>
                    {condition.expansionSource ? (
                      <span className="px-2 sm:px-3 py-1 rounded-none text-xs sm:text-sm font-medium bg-gray-200 text-gray-700">
                        KB-linked variant
                      </span>
                    ) : (
                      <span
                        className={`px-2 sm:px-3 py-1 rounded-none text-xs sm:text-sm font-medium ${
                          condition.severity === "high"
                            ? "bg-red-100 text-red-700"
                            : condition.severity === "moderate"
                              ? "bg-amber-100 text-amber-700"
                              : "bg-green-100 text-green-700"
                        }`}
                      >
                        {condition.severity} severity
                      </span>
                    )}
                    {group && (
                      <span className="px-2 sm:px-3 py-1 rounded-none text-xs sm:text-sm font-medium border border-[#d4c5b0] text-[#6d1d00] bg-white">
                        Related group: {group.name}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-start gap-3 sm:gap-4 flex-shrink-0">
                  <div className="text-right">
                    <div className="text-2xl sm:text-3xl font-bold text-[#8b2500] leading-none">
                      {Math.round(condition.confidence * 100)}%
                    </div>
                    <div className="text-xs sm:text-sm text-gray-500">Confidence</div>
                  </div>
                  <div className="flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 border border-gray-200 text-gray-500" aria-hidden="true">
                    {isExpanded ? (
                      <ChevronUp className="h-4 w-4 sm:h-5 sm:w-5" />
                    ) : (
                      <ChevronDown className="h-4 w-4 sm:h-5 sm:w-5" />
                    )}
                  </div>
                </div>
              </button>

              {/* Card body — collapsed by default unless expandedIndexes contains this index */}
              {isExpanded && (
              <div id={`diagnosis-body-${index}`} className="px-5 md:px-6 pb-5 md:pb-6 pt-0">
              <p className="text-sm sm:text-base text-gray-600 mb-4 sm:mb-6 leading-relaxed">{condition.description}</p>
              <AskAbout about={`Condition on my list: ${condition.name}`} className="mb-4 sm:mb-6" />

              {/* Family enrichment callout */}
              {(() => {
                const enrichment = analysisData.familyEnrichments?.find(
                  (fe) => fe.topDiagnosisInFamily.toLowerCase() === condition.name.toLowerCase()
                    || condition.name.toLowerCase().includes(fe.topDiagnosisInFamily.toLowerCase())
                    || fe.topDiagnosisInFamily.toLowerCase().includes(condition.name.toLowerCase())
                )
                if (!enrichment?.differentiatingTest) return null
                const dt = enrichment.differentiatingTest
                const subtypes = dt.perSubtype.filter((s) => s.uniqueFindings.length > 0).slice(0, 4)
                if (subtypes.length === 0) return null
                return (
                  <div className="bg-[#faf6f0] border border-[#d4c5b0] p-4 mb-4 sm:mb-6">
                    <div className="text-sm font-semibold text-[#8b2500] mb-2">
                      This condition belongs to a family of {enrichment.totalSubtypes} related subtypes.{" "}
                      {dt.modalityLabel} can determine the exact subtype:
                    </div>
                    <ul className="space-y-1 ml-1">
                      {subtypes.map((s, idx) => (
                        <li key={idx} className="text-xs sm:text-sm text-[#5a5a5a] flex items-start">
                          <span className="mr-2 text-[#8b2500]">&bull;</span>
                          <span>
                            <span className="font-medium">{s.diseaseName}</span>
                            {s.uniqueFindings[0] && <span> &mdash; {s.uniqueFindings[0]}</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })()}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                <div>
                  <h4 className="text-sm sm:text-base font-semibold text-gray-900 mb-2 sm:mb-3 flex items-center space-x-2">
                    <Activity className="h-4 w-4 sm:h-5 sm:w-5 text-[#8b2500]" />
                    <span>Matching Symptoms</span>
                  </h4>
                  <ul className="space-y-1 sm:space-y-2">
                    {condition.symptoms.map((symptom, idx) => (
                      <li key={idx} className="text-xs sm:text-sm text-gray-600 flex items-start">
                        <span className="mr-2">•</span>
                        <span>{symptom}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h4 className="text-sm sm:text-base font-semibold text-gray-900 mb-2 sm:mb-3 flex items-center space-x-2">
                    <AlertTriangle className="h-4 w-4 sm:h-5 sm:w-5 text-amber-600" />
                    <span>Evidence Against</span>
                  </h4>
                  <ul className="space-y-1 sm:space-y-2">
                    {condition.riskFactors.map((factor, idx) => (
                      <li key={idx} className="text-xs sm:text-sm text-gray-600 flex items-start">
                        <span className="mr-2">•</span>
                        <span>{factor}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              </div>
              )}
            </div>
            )
          })}
        </div>

        {/* One question, in the page: never a pop-up. */}
        <UsefulQuestion requestId={clinicalRequestId} />

        <div className="mt-8 sm:mt-12">
        {/* What published sources say — renders nothing unless the report has the section */}
        <SourcedFindingsCard findings={sourced} />

        {/* Summary Statistics */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 md:gap-6 mb-8 sm:mb-12">
          <div className="bg-white rounded-none border border-gray-100 p-4 sm:p-6 md:p-8 text-center">
            <div className="text-3xl sm:text-4xl md:text-5xl font-bold text-[#8b2500] mb-2">
              {analysisData.metadata.totalConditions}
            </div>
            <div className="text-xs sm:text-sm md:text-base text-gray-600">Conditions Analyzed</div>
          </div>
          <div className="bg-white rounded-none border border-gray-100 p-4 sm:p-6 md:p-8 text-center">
            <div className="text-3xl sm:text-4xl md:text-5xl font-bold text-amber-600 mb-2">
              {analysisData.metadata.rareDiseasesCount}
            </div>
            <div className="text-xs sm:text-sm md:text-base text-gray-600">Rare Diseases</div>
          </div>
          <div className="bg-white rounded-none border border-gray-100 p-4 sm:p-6 md:p-8 text-center">
            <div className="text-3xl sm:text-4xl md:text-5xl font-bold text-[#8b2500] mb-2">
              {Math.round(analysisData.metadata.avgConfidence * 100)}%
            </div>
            <div className="text-xs sm:text-sm md:text-base text-gray-600">Avg Confidence</div>
          </div>
          <div className="bg-white rounded-none border border-gray-100 p-4 sm:p-6 md:p-8 text-center">
            <div className="text-3xl sm:text-4xl md:text-5xl font-bold text-red-600 mb-2">
              {analysisData.metadata.complexConditionsCount}
            </div>
            <div className="text-xs sm:text-sm md:text-base text-gray-600">Complex Cases</div>
          </div>
        </div>

        </div>

        {/* Integrative-medicine perspective (opt-in, complementary — never gates clinical) */}
        {clinicalRequestId && (
          <IntegrativeCTACard clinicalRequestId={clinicalRequestId} optedIn={integrativeOptIn} />
        )}
      </div>

      {/* Fixed Bottom Navigation */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 shadow-lg z-50 safe-area-bottom">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-4">
          <div className="flex items-center justify-between gap-3">
            <button
              // Back goes to the Review step, where answers can be changed.
              // It used to go to /analysis, which started a second full run.
              onClick={() => router.push("/step-4")}
              className="flex items-center justify-center space-x-2 px-4 sm:px-6 py-3 rounded-none border-2 border-gray-300 text-gray-700 font-semibold hover:border-[#d4c5b0] hover:text-[#8b2500] transition-all min-w-[100px] sm:min-w-[140px] text-sm sm:text-base"
            >
              <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
              <span>Edit answers</span>
            </button>

            {hasClarifyingQuestions ? (
              // Refinement is the standard next step when clarifying questions
              // were generated. The refine flow itself routes to /results/next-steps
              // after submission, so users still reach recommendations — they just
              // can't skip the refinement.
              <button
                onClick={() => router.push("/results/refine")}
                title="Answer 1-5 follow-up questions before viewing recommendations"
                aria-label="Refine results"
                className="flex-1 max-w-md flex items-center justify-center space-x-2 px-4 sm:px-6 py-3 rounded-none bg-[#8b2500] hover:bg-[#6d1d00] text-white font-semibold transition-all text-sm sm:text-base"
              >
                <Sparkles className="h-4 w-4 sm:h-5 sm:w-5" />
                <span>Refine diagnoses (3–5 questions)</span>
                <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
            ) : (
              <button
                onClick={() => router.push("/results/next-steps")}
                className="flex-1 max-w-md flex items-center justify-center space-x-2 px-4 sm:px-6 py-3 rounded-none bg-[#8b2500] hover:bg-[#6d1d00] text-white font-semibold transition-all text-sm sm:text-base"
              >
                <span>See Recommendations</span>
                <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
