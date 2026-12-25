import { type NextRequest, NextResponse } from "next/server"
import { fetchWithResilience } from "@/lib/llm-retry"
import { MODELS, openaiLimits } from "@/lib/models"
import { NO_REPORT, REPORT_CHECK_MIN_CHARS, readReportCheck } from "@/lib/intake/history-check"

/**
 * One question about the history a visitor entered, asked on the Review step
 * beside the symptom reading: does the text hold a test report whose results
 * cannot be told from it? (A report that marks positives by highlighting reads
 * as a list of everything tested.) The answer only decides whether a notice is
 * shown (lib/intake/history-check.ts). It is not saved, and it never reaches
 * the analysis: the symptom reading and the pipeline are untouched, so
 * benchmark results cannot change.
 *
 * Any failure answers "no report": the visitor simply sees no notice.
 */
export const maxDuration = 60

// Enough to see a report and how it marks its results; a long upload is not read whole.
// The start and the end are both kept, because a document may sit before or after the person's own words.
const HEAD_CHARS = 8_000
const TAIL_CHARS = 4_000
const excerpt = (text: string) =>
  text.length <= HEAD_CHARS + TAIL_CHARS ? text : `${text.slice(0, HEAD_CHARS)}\n[…]\n${text.slice(-TAIL_CHARS)}`

const SYSTEM = `You check text that a person entered into a medical history form. Besides their own account, the text may contain a medical document that was pasted in or read from an uploaded file: a lab report, a test panel, an imaging report, a clinic letter.

Answer with JSON only:
{
  "containsReport": true or false,
  "reportKind": "a few words naming the document, or null",
  "resultsUnclear": true or false
}

containsReport: true only when the text includes the body of such a document, not when the person merely mentions having had a test.

resultsUnclear: true only when the document reports test results but the text does not let a reader tell what the results were. Typical cases: results were marked by highlighting, colour, bold type, ticks or position in a column, which plain text has lost; every item tested is listed with no result beside it; a legend explains markings that appear nowhere in the text. If each result is stated in words or numbers ("positive", "negative", "12.4 g/dL", "not detected"), resultsUnclear is false.

Do not judge what any result means medically. Do not repeat the text.`

export async function POST(request: NextRequest) {
  try {
    const { text } = await request.json()
    if (typeof text !== "string" || text.trim().length < REPORT_CHECK_MIN_CHARS) {
      return NextResponse.json(NO_REPORT)
    }
    const openaiApiKey = process.env.OPENAI_API_KEY
    if (!openaiApiKey) return NextResponse.json(NO_REPORT)

    const response = await fetchWithResilience(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${openaiApiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: MODELS.intakeCheck,
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: excerpt(text) },
          ],
          ...openaiLimits(MODELS.intakeCheck, 200, 0),
          response_format: { type: "json_object" },
        }),
      },
      { maxRetries: 1, timeoutMs: 25_000, label: "intake-check" },
    )
    if (!response.ok) {
      console.warn(`[intake-check] model answered ${response.status}; no notice shown`)
      return NextResponse.json(NO_REPORT)
    }
    const data = await response.json()
    let parsed: unknown = null
    try {
      parsed = JSON.parse(data.choices?.[0]?.message?.content || "")
    } catch {
      /* unreadable answer: no notice */
    }
    return NextResponse.json(readReportCheck(parsed))
  } catch (error: any) {
    console.warn(`[intake-check] failed (${error?.message || "unknown"}); no notice shown`)
    return NextResponse.json(NO_REPORT)
  }
}
