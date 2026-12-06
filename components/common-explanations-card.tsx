import type { CommonExplanationsBlock } from "@/lib/types"

/**
 * The common-explanations block. Rendered only when the pipeline attached
 * one, which happens only when the head-to-head review judged a common
 * condition the most likely explanation: ahead of the whole ranked list and
 * ahead of "neither" (see lib/pipeline/common-gate.ts). When nothing
 * qualifies the result carries no block and this renders nothing.
 *
 * No numbers are shown. The ranked list's scores measure criteria fulfilment
 * and the review's estimates are parts of a different whole; printing either
 * beside the other invites a comparison that means nothing.
 *
 * Shared by the results screen and the printable report so both say the
 * same thing.
 */
export function CommonExplanationsCard({
  block,
  compact = false,
}: {
  block: CommonExplanationsBlock | null | undefined
  /** Tighter spacing for the printable report. */
  compact?: boolean
}) {
  const shown = block?.shown?.filter((c) => c && c.name) ?? []
  if (!block || shown.length === 0) return null

  const one = shown.length === 1
  const pad = compact ? "p-4" : "p-5 md:p-6"
  const h = compact ? "text-base" : "text-lg sm:text-xl"
  const unexplained = block.unexplained ?? []

  return (
    <section
      aria-label="Common explanations"
      className={`border-2 border-[#8b2500] bg-white rounded-none ${compact ? "mb-5" : "mb-6 sm:mb-10"}`}
    >
      <div className={`${pad} border-b border-gray-200`}>
        <h2 className={`${h} font-bold text-gray-900 leading-tight`}>
          {one
            ? "A common condition is the more likely explanation"
            : "Common conditions are the more likely explanation"}
        </h2>
        <p className="mt-2 text-sm text-gray-700 leading-relaxed">
          This analysis looks for rare and complex conditions. A separate check weighed common conditions against the
          ranked list below and judged {one ? "this common condition" : "these common conditions, most likely first,"}{" "}
          more likely to be the main explanation. It is worth settling {one ? "this" : "these"} first. A common cause
          does not rule out a rare one.
        </p>
        {block.summary && <p className="mt-2 text-sm text-gray-700 leading-relaxed">{block.summary}</p>}
      </div>

      <div className="divide-y divide-gray-200">
        {shown.map((c, i) => (
          <div key={i} className={pad}>
            <h3 className={`${compact ? "text-sm" : "text-base sm:text-lg"} font-semibold text-gray-900 leading-snug`}>
              {c.name}
            </h3>

            <div className={`mt-3 grid grid-cols-1 ${compact ? "" : "md:grid-cols-2"} gap-4`}>
              {c.evidenceFor?.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">What supports it</h4>
                  <ul className="space-y-1 text-sm text-gray-700">
                    {c.evidenceFor.map((e, j) => (
                      <li key={j} className="flex items-start">
                        <span className="mr-2">•</span>
                        <span>{e}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {c.evidenceAgainst?.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
                    What it does not explain
                  </h4>
                  <ul className="space-y-1 text-sm text-gray-700">
                    {c.evidenceAgainst.map((e, j) => (
                      <li key={j} className="flex items-start">
                        <span className="mr-2">•</span>
                        <span>{e}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {c.settlingTest && (
              <p className="mt-3 text-sm text-gray-800">
                <span className="font-semibold">What would settle it: </span>
                {c.settlingTest}
              </p>
            )}
          </div>
        ))}
      </div>

      {unexplained.length > 0 && (
        <div className={`${pad} border-t border-gray-200 bg-[#faf6f0]`}>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
            Not explained by a common condition
          </h4>
          <ul className="space-y-1 text-sm text-gray-700">
            {unexplained.map((u, i) => (
              <li key={i} className="flex items-start">
                <span className="mr-2">•</span>
                <span>{u}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-gray-700">These are the reasons to keep the conditions below in view.</p>
        </div>
      )}
    </section>
  )
}
