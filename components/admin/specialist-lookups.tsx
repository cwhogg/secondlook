/**
 * Admin run page: what each specialist looked up, which knowledge-base
 * passages it was given, and any questionnaire it mapped the patient's input
 * onto. Admin only: none of this is shown to visitors.
 */
import type { AnalysisResult } from "@/lib/types"

type Specialist = NonNullable<NonNullable<AnalysisResult["pipelineMetadata"]["specialistPool"]>["perSpecialistResults"]>[number]

export function SpecialistLookups({ specialists }: { specialists: Specialist[] }) {
  const shown = specialists.filter(
    (s) => s.toolCalls?.length || s.knowledgeItems?.length || s.instrumentAssessments?.length || s.toolLoopFallback || s.hypothesisNames?.length,
  )
  if (shown.length === 0) return null
  return (
    <div className="bg-white border border-gray-200 p-5">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">Specialists: lookups and knowledge base</h2>
      <p className="text-xs text-gray-500 mb-4">
        What each specialist proposed, looked up and was given from its knowledge base. The general internist has no lookups and no knowledge base.
      </p>
      <div className="space-y-5">
        {shown.map((s) => {
          const rejected = (s.toolCalls || []).filter((c) => c.rejected)
          const given = s.knowledgeItems || []
          return (
            <div key={s.specialty} className="border-t border-gray-100 pt-4 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-2">
                <span className="text-sm font-semibold text-gray-900">{s.specialty}</span>
                <span className="text-xs text-gray-500">
                  {s.turns ? `${s.turns} turn${s.turns === 1 ? "" : "s"}` : "1 turn"} · {(s.toolCalls || []).length} lookup
                  {(s.toolCalls || []).length === 1 ? "" : "s"} · {(s.durationMs / 1000).toFixed(0)}s
                  {typeof s.tokensIn === "number" ? ` · ${s.tokensIn.toLocaleString()} tokens in (${(s.cachedTokensIn || 0).toLocaleString()} cached), ${(s.tokensOut || 0).toLocaleString()} out` : ""}
                </span>
              </div>
              {s.toolLoopFallback && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 px-2 py-1 mb-2">
                  Lookups failed and this specialist answered without them: {s.toolLoopFallback}
                </p>
              )}
              {rejected.length > 0 && (
                <p className="text-xs text-red-800 bg-red-50 border border-red-200 px-2 py-1 mb-2">
                  {rejected.length} outside search{rejected.length === 1 ? " was" : "es were"} refused before sending (see below).
                </p>
              )}
              {s.hypothesisNames && s.hypothesisNames.length > 0 && (
                <p className="text-xs text-gray-700 mb-2">
                  <span className="text-gray-500">Proposed:</span> {s.hypothesisNames.join(" · ")}
                </p>
              )}
              {(s.toolCalls || []).length > 0 && (
                <table className="w-full text-xs mb-3">
                  <thead className="border-b border-gray-200">
                    <tr className="text-left text-gray-500">
                      <th className="py-1 pr-3 font-semibold w-10">Turn</th>
                      <th className="py-1 pr-3 font-semibold w-40">Lookup</th>
                      <th className="py-1 pr-3 font-semibold">Asked</th>
                      <th className="py-1 pr-3 font-semibold text-right w-16">Results</th>
                      <th className="py-1 font-semibold text-right w-14">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(s.toolCalls || []).map((c, i) => (
                      <tr key={i} className="border-b border-gray-100 align-top">
                        <td className="py-1 pr-3 text-gray-500">{c.turn}</td>
                        <td className="py-1 pr-3 text-gray-700 font-mono">{c.tool}</td>
                        <td className="py-1 pr-3 text-gray-800">
                          {c.query}
                          {c.rejected && <span className="text-red-700"> — refused: {c.rejected}</span>}
                          {c.error && <span className="text-amber-700"> — failed: {c.error}</span>}
                        </td>
                        <td className="py-1 pr-3 text-gray-700 text-right">{c.results}</td>
                        <td className="py-1 text-gray-500 text-right">{(c.durationMs / 1000).toFixed(1)}s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {given.length > 0 && (
                <div className="mb-3">
                  <p className="text-xs text-gray-500 mb-1">
                    Knowledge-base passages given ({given.filter((k) => k.used).length} of {given.length} marked as applied by the specialist)
                  </p>
                  <ul className="text-xs space-y-1">
                    {given.map((k, i) => (
                      <li key={k.id} className={k.used ? "text-gray-900" : "text-gray-500"}>
                        <span className="font-mono">K{i + 1}</span> {k.used ? "✓ " : ""}
                        {k.title} <span className="text-gray-400">({k.type}, {k.via === "prompt" ? "in the prompt" : "from a search"})</span>
                        <br />
                        <span className="text-gray-400">{k.source}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(s.instrumentAssessments || []).map((a, i) => (
                <div key={i} className="text-xs border border-gray-200 bg-gray-50 p-2 mb-2">
                  <p className="font-semibold text-gray-900">
                    {a.instrument} <span className="font-normal text-gray-500">— partial, from the patient&apos;s free text; not a validated score</span>
                  </p>
                  <p className="text-gray-800 mt-1">{a.partialResult}</p>
                  <p className="text-gray-700 mt-1">{a.interpretation}</p>
                  <p className="text-gray-500 mt-1">
                    Answered: {a.itemsAnswered.map((x) => `${x.item}${x.value ? ` = ${x.value}` : ""}`).join("; ") || "none"}
                  </p>
                  <p className="text-gray-500 mt-1">Not answered: {a.itemsNotAnswered.join("; ") || "none"}</p>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
