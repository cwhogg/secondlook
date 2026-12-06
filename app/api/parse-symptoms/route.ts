import { type NextRequest, NextResponse } from "next/server"
import { fetchWithResilience } from "@/lib/llm-retry"
import { MODELS, openaiLimits } from "@/lib/models"

export const maxDuration = 300

const MAX_RETRIES = 3

async function callOpenAIWithRetry(
  openaiApiKey: string,
  messages: Array<{ role: string; content: string }>,
): Promise<Response> {
  // Per-attempt timeout + retry on 429/5xx/network so a hung or overloaded
  // OpenAI doesn't leave the client's symptom-extraction step spinning with
  // no error (the stage-0 "stuck after symptom extraction" report).
  return fetchWithResilience(
    "https://api.openai.com/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openaiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODELS.parseSymptoms,
        messages,
        ...openaiLimits(MODELS.parseSymptoms, 16000, 0.3),
        response_format: { type: "json_object" },
      }),
    },
    {
      maxRetries: MAX_RETRIES,
      timeoutMs: 90_000,
      label: "parse-symptoms",
      onRetry: (info) =>
        console.log(
          `[parse-symptoms] retry ${info.attempt + 1}/${MAX_RETRIES} (${info.status || info.error}) in ${info.delayMs}ms`,
        ),
    },
  )
}

export async function POST(request: NextRequest) {
  try {
    const { text, patientAge, patientSex } = await request.json()

    // 40-char floor matches the client-side validation on step-2. Below
    // this the model reliably returns 0 symptoms or nonsense, both of
    // which look like generic pipeline failures downstream.
    if (!text || text.trim().length < 40) {
      return NextResponse.json(
        { error: "Symptom description too short — please add more detail." },
        { status: 400 },
      )
    }

    const openaiApiKey = process.env.OPENAI_API_KEY
    if (!openaiApiKey) {
      return NextResponse.json({ error: "OpenAI API key not configured" }, { status: 503 })
    }

    const prompt = `
You are a medical symptom parser specializing in translating patient language into SNOMED CT-compatible medical terminology. You must interpret ALL patient descriptions — including functional limitations, anecdotal reports, and colloquial language — as clinical symptoms.

Patient Information:
- Age: ${patientAge}
- Sex: ${patientSex}

Patient Description: "${text}"

Extract symptoms AND explicitly excluded/denied findings, returning them as a JSON object with this exact structure:
{
  "symptoms": [
    {
      "originalPhrase": "exact words/phrase the patient used",
      "medicalTerm": "SNOMED CT-compatible medical term",
      "alternativeSearchTerms": ["synonym 1", "synonym 2", "synonym 3"],
      "severity": "mild/moderate/severe or null",
      "duration": "timeframe or null",
      "bodyPart": "affected body part or null",
      "category": "motor|sensory|pain|cognitive|autonomic|constitutional"
    }
  ],
  "excludedFindings": [
    {
      "originalPhrase": "the exact phrase that referenced the absent finding (e.g., 'I tested negative for celiac')",
      "medicalTerm": "SNOMED CT-compatible medical term for the absent finding (e.g., 'celiac disease')",
      "alternativeSearchTerms": ["synonym 1", "synonym 2"],
      "bodyPart": "affected body part or null",
      "category": "motor|sensory|pain|cognitive|autonomic|constitutional"
    }
  ]
}

CRITICAL INTERPRETATION RULES:
1. FUNCTIONAL DESCRIPTIONS are symptoms. Translate them to clinical terms:
   - "can't grip things" → medicalTerm: "grip weakness", alternativeSearchTerms: ["reduced grip strength", "hand weakness", "loss of grip"]
   - "fumbling with keys" → medicalTerm: "impaired fine motor coordination", alternativeSearchTerms: ["loss of manual dexterity", "impaired hand coordination", "clumsiness of hand"]
   - "fingers don't work right" → medicalTerm: "finger motor dysfunction", alternativeSearchTerms: ["impaired finger dexterity", "finger weakness", "loss of finger coordination"]

2. ANECDOTAL EVIDENCE implies symptoms. Extract the underlying clinical finding:
   - "dropped a glass three times" → medicalTerm: "involuntary release of objects", alternativeSearchTerms: ["grip weakness", "loss of grip strength", "hand weakness"]
   - "keep bumping into things" → medicalTerm: "impaired spatial awareness", alternativeSearchTerms: ["clumsiness", "poor coordination", "ataxia"]
   - "can't button my shirt anymore" → medicalTerm: "impaired fine motor coordination", alternativeSearchTerms: ["loss of manual dexterity", "finger dexterity impairment", "reduced hand function"]

3. COLLOQUIAL LANGUAGE must be mapped to recognized medical terms:
   - "a persistent cramp" → medicalTerm: "muscle cramp", alternativeSearchTerms: ["muscle spasm", "cramping", "involuntary muscle contraction"]
   - "feels numb" → medicalTerm: "numbness", alternativeSearchTerms: ["paresthesia", "hypoesthesia", "sensory loss"]

4. DO NOT TURN GOOD NEWS INTO A PROBLEM. A statement that something is normal, preserved, strong, or getting better is not a new symptom:
   - PRESERVED OR NORMAL FUNCTION ("strong hand grip", "walks without difficulty", "smiles and follows faces") is evidence that a problem is ABSENT. Do not add it to symptoms. Put the corresponding impairment in excludedFindings (e.g. "strong hand grip" → excludedFindings medicalTerm: "grip weakness").
   - AN IMPROVING OR RESOLVING PROBLEM ("head control is improving", "the swelling has gone down a lot") describes a problem that existed and is getting better. Extract that underlying problem ONCE, in neutral terms that do not overstate it (e.g. "delayed head control", not "impaired head control"), set severity to "mild" unless the text says otherwise, and put the trend in "duration" (e.g. "improving since birth"). Never invent a worse or different symptom from it.
   - If the text only says a function is improving and gives no sign there was ever a problem with it, do not extract anything for it.

FIELD REQUIREMENTS:
- "originalPhrase": exact words the patient used
- "medicalTerm": use SNOMED CT / UMLS-compatible clinical terminology. Prefer terms that exist in medical ontologies (e.g., "muscle cramp" not "crampy feeling")
- "alternativeSearchTerms": provide 2-3 synonyms or related UMLS-searchable terms. IMPORTANT: the FIRST alternative MUST be a simple, well-known SNOMED CT concept (1-2 words, e.g., "abdominal pain", "paresthesia", "weakness", "fatigue"). Subsequent alternatives can be more specific. For compound symptoms (e.g., "weakness and tingling in arms"), split into the core concepts as alternatives (e.g., ["weakness", "paresthesia", "limb weakness"])
- "severity": mild/moderate/severe based on context, or null
- "duration": timeframe if mentioned, or null
- "bodyPart": affected body part or null
- "category": classify as motor, sensory, pain, cognitive, autonomic, or constitutional

Every distinct symptom or functional complaint MUST be extracted as a separate entry. Do not skip descriptions just because they are colloquial or anecdotal. One patient phrase normally yields ONE entry: split a phrase only when it names genuinely different symptoms, and never emit several entries that restate the same finding in different words.

EXCLUDED FINDINGS — these are equally important:
A finding is "excluded" when the description explicitly says it is ABSENT, NEGATIVE, NORMAL, DENIED, or RULED OUT. Examples that produce excludedFindings entries:
- "However, the following features were excluded: Pericardial effusion, Bicuspid aortic valve, ..." → excludedFindings: ["Pericardial effusion", "Bicuspid aortic valve", ...]
- "denies fever, chills, or weight loss" → excludedFindings: ["fever", "chills", "weight loss"]
- "no chest pain or shortness of breath" → excludedFindings: ["chest pain", "shortness of breath"]
- "normal vision, hearing intact" → excludedFindings: ["vision loss", "hearing loss"]

Rules for excludedFindings (same shape as symptoms, minus severity/duration):
- "originalPhrase" is the exact patient/source phrase that referenced the absent finding, NEGATION INCLUDED. Example: "denies fever" — that's the originalPhrase. The medicalTerm strips the negation.
- "medicalTerm" is the clinical / SNOMED-style term for the finding itself, WITHOUT the negation ("fever", not "no fever").
- "alternativeSearchTerms" follows the same UMLS-friendly rules as for symptoms — provide 2-3 synonyms. The FIRST alternative MUST be a simple 1-2 word SNOMED concept.
- Split compound denials into separate entries.
- ONLY include findings that are clearly stated as absent / negative / normal / denied / ruled out. Do not infer.
- If nothing is explicitly excluded, return excludedFindings: [].
- Excluded findings must NEVER also appear in the symptoms array.
`

    const response = await callOpenAIWithRetry(openaiApiKey, [
      {
        role: "system",
        content:
          "You are a medical symptom extraction assistant that specializes in interpreting functional descriptions, anecdotal evidence, and colloquial language as clinical symptoms. Return only valid JSON. Every symptom must include originalPhrase, medicalTerm (SNOMED CT-compatible), alternativeSearchTerms (2-3 synonyms), and category.",
      },
      {
        role: "user",
        content: prompt,
      },
    ])

    if (!response.ok) {
      const errorText = await response.text()
      console.error(`[parse-symptoms] OpenAI API error ${response.status}:`, errorText)
      // Surface the actual OpenAI error message for debugging
      let openaiMessage = `OpenAI API error: ${response.status}`
      try {
        const parsed = JSON.parse(errorText)
        if (parsed.error?.message) openaiMessage = parsed.error.message
      } catch {}
      return NextResponse.json(
        { error: openaiMessage },
        { status: response.status === 429 ? 429 : 502 }
      )
    }

    const data = await response.json()
    const content = data.choices[0]?.message?.content

    if (!content) {
      return NextResponse.json({ error: "No response from OpenAI" }, { status: 502 })
    }

    try {
      const parsedSymptoms = JSON.parse(content)
      return NextResponse.json(parsedSymptoms)
    } catch {
      console.error("[parse-symptoms] Failed to parse JSON:", content)
      return NextResponse.json({ error: "Failed to parse symptom data" }, { status: 500 })
    }
  } catch (error: any) {
    console.error("[parse-symptoms] Error:", error.message)
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 })
  }
}
