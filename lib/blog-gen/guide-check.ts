// Code check for navigation guides (guide.ts). A guide is about how to search
// for a diagnosis, so it has no fact sheet behind it, and the rule is that it
// carries no medical facts that would need one: no statistics, no doses, no
// appeals to unnamed research. This check catches what code can catch; a
// second model reads for the rest. Pure: see guide-check.test.ts.

/** Reasons the text fails, empty when it passes. */
export function guideProblems(bodyMarkdown: string): string[] {
  const problems: string[] = []
  // Links and list numbering are not claims.
  const text = bodyMarkdown
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/^\s*\d+\.\s/gm, "")

  if (!/^\s*\*\*Short answer:\*\*/.test(bodyMarkdown)) problems.push('does not open with "**Short answer:**"')
  const questionHeadings = (bodyMarkdown.match(/^##\s+.+\?\s*$/gm) || []).length
  if (questionHeadings < 4) problems.push(`has ${questionHeadings} question headings; needs at least four`)
  if (!/\/(start|step-1)\b/.test(bodyMarkdown)) problems.push("has no link to start an analysis")

  if (/\d\s?%|\bpercent\b/i.test(text)) problems.push("contains a percentage")
  if (/\b\d+\s?(mg|mcg|µg|ml|iu|units)\b/i.test(text)) problems.push("contains a dose")
  const bigNumbers = (text.match(/\b\d[\d,.]*\b/g) || []).filter((n) => Number(n.replace(/,/g, "")) > 10)
  if (bigNumbers.length > 0) problems.push(`contains a number above ten (${bigNumbers.slice(0, 3).join(", ")})`)
  if (/\b(1|one) in \d+|\bout of (every )?\d+/i.test(text)) problems.push("contains a rate")
  if (/\b(studies|research|a study|evidence|data) (shows?|suggests?|found|finds|indicates?|proves?)\b/i.test(text))
    problems.push("appeals to research without a source")
  if (/\b(most|many|the majority of) (patients|people) with\b/i.test(text)) problems.push("generalises about patients with a condition")
  return problems
}
