import { ExternalLink, BookOpenCheck } from "lucide-react"
import type { SourcedFindings } from "@/lib/types"

/**
 * "What published sources say": statements the pipeline looked up for this
 * report and checked against the text they cite (lib/assistant/
 * report-evidence.ts). Renders nothing when the report has no such section.
 */
export function SourcedFindingsCard({ findings, print = false }: { findings?: SourcedFindings | null; print?: boolean }) {
  if (!findings || !Array.isArray(findings.statements) || findings.statements.length === 0) return null
  const sources = new Map(findings.sources.map((s) => [s.id, s]))
  const looked = new Date(findings.generatedAt)
  const when = Number.isNaN(looked.getTime()) ? "" : looked.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })

  return (
    <section
      aria-label="What published sources say"
      className={print ? "mb-6 avoid-break" : "mb-4 sm:mb-6 border border-[#d4c5b0] border-l-4 border-l-[#1a5f7a] bg-white p-4 sm:p-5"}
    >
      {print ? (
        <h2 className="font-sans text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8b2500] mb-3 pb-1.5 border-b border-[#d4c5b0]">
          What published sources say
        </h2>
      ) : (
        <div className="flex items-start gap-3">
          <BookOpenCheck className="h-5 w-5 mt-0.5 text-[#1a5f7a] flex-shrink-0" strokeWidth={1.8} />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#1a5f7a]">Looked up for this report</p>
            <h2 className="mt-0.5 text-base sm:text-lg font-bold text-gray-900">What published sources say</h2>
          </div>
        </div>
      )}
      <p className={`${print ? "text-[12px]" : "mt-2 text-sm"} text-gray-600 leading-relaxed`}>
        {findings.condition ? (
          <>
            These statements are about <strong className="font-semibold text-gray-900">{findings.condition}</strong>, the
            condition ranked first when this report was prepared. It is a possibility to discuss with your doctor, not a
            diagnosis.{" "}
          </>
        ) : null}
        Each statement comes from a source SecondLook looked up{when ? ` on ${when}` : ""} and was checked against that
        source. It describes what has been published, not what will happen to one person.
        {findings.condition ? "" : " Take it to your doctor."}
      </p>
      <ul className={`${print ? "mt-2 space-y-2" : "mt-3 space-y-3"}`}>
        {findings.statements.map((s, i) => (
          <li key={i} className={`border-l-2 pl-3 ${s.kind === "condition" ? "border-[#1a5f7a]" : "border-gray-300"}`}>
            {s.kind === "not-established" && (
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-0.5">Not established in the sources searched</p>
            )}
            <p className={`${print ? "text-[13px]" : "text-sm sm:text-[15px]"} text-gray-900 leading-relaxed`}>{s.text}</p>
            {s.cites.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                {s.cites.map((c) => {
                  const src = sources.get(c)
                  if (!src) return null
                  const label = `${src.sourceName}${src.date ? ` · ${src.date}` : ""} · ${src.title.length > 80 ? `${src.title.slice(0, 80)}…` : src.title}`
                  return src.url ? (
                    <a
                      key={c}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-[#1a5f7a] underline underline-offset-2 hover:text-[#0f3d4f] break-words"
                    >
                      {label}
                      <ExternalLink className="h-3 w-3 flex-shrink-0" />
                    </a>
                  ) : (
                    <span key={c} className="text-xs text-gray-600">
                      {label}
                    </span>
                  )
                })}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
