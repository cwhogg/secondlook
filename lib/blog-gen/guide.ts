/**
 * Navigation guides: articles about the search for a diagnosis itself (how to
 * prepare for an appointment, what to do when tests are normal), not about
 * one disease. A disease post is grounded in a knowledge-base fact sheet; a
 * guide has none, so the rule is different and stricter:
 *
 *   A guide gives practical steps. It states no medical fact that would need
 *   a source: nothing about what a disease is, how common anything is, how
 *   accurate a test is, or what a treatment does.
 *
 * Enforced three ways: the writer is told so, a code check rejects numbers,
 * doses and appeals to unnamed research (guide-check.ts), and a second model
 * from a different vendor reads the draft and names any sentence that states
 * such a fact. A draft that still fails after one rewrite is not published.
 */
import { callAnthropic } from "@/lib/anthropic"
import { BaseAgent } from "@/lib/agents/base-agent"
import { MODELS } from "@/lib/models"
import type { GeneratedPost } from "./generate"
import type { GuideTopic } from "./guide-topics"
import { guideProblems } from "./guide-check"

const SITE = "https://www.secondlookdx.com"
const WRITER_MODEL = process.env.BLOG_WRITER_MODEL || MODELS.blogWriter

const WRITER_PROMPT = `You are a writer creating practical guides for SecondLook, a tool for people whose symptoms have not been explained. Your reader has been unwell for a long time, has seen several doctors, and wants to know what to do next. Write with warmth, clarity and respect. No hype, no fear, no false hope.

THE RULE THAT MATTERS MOST: this guide is about what to DO, not about medicine.
- Give practical steps: what to write down, what to bring, what to ask, how to follow up.
- State NO medical facts that would need a source. Nothing about what any disease is or how it presents, how common anything is, how long diagnosis takes on average, how accurate any test is, or what any treatment does. No statistics, percentages, rates or figures of any kind. Do not write "studies show" or "research suggests". Do not name drugs or doses.
- Do not name specific diseases as examples of what the reader might have.
- Never tell the reader what is wrong with them or to start, stop or change a treatment. Symptoms that could be an emergency: say to seek urgent care, in general terms, once.
- You may explain what a kind of appointment, document or professional is for in general terms (what a referral is, what a specialist does).

STRUCTURE (do NOT include an H1 — the title is separate; do NOT include frontmatter). People often reach this guide through an AI assistant that lifts one section to answer a question, so every section must stand on its own:
1. Open with one paragraph that begins "**Short answer:**" — two or three sentences that answer the guide's question directly.
2. Then five to seven ## H2 sections. Write each heading as a question the reader would ask, ending in a question mark. The first sentence of each section answers its heading. Never write "as mentioned above" or "see below".
3. Use a numbered list where the reader should do things in order, and one markdown table where a side-by-side layout helps (for example: What to bring | Why it helps). A table cell holds a short phrase.
4. Close with one line inviting the reader to run their history through SecondLook: link to ${SITE}/step-1 as "start a free symptom analysis". Then a one-line disclaimer: this guide is general information, not medical advice.
Target 900–1,300 words.

OUTPUT: return ONLY a single JSON object, no markdown fences, exactly this shape:
{
  "title": "the guide's question or a close, natural version of it (max ~75 characters)",
  "description": "meta description, 150–158 characters, says plainly what the reader will be able to do",
  "targetKeywords": ["5–8 phrases a person would type or ask an assistant"],
  "bodyMarkdown": "the full guide body in markdown, starting with the Short answer paragraph",
  "tweet1": "a plain, relatable one-line hook (max 240 characters). No link, no hashtags.",
  "tweet2": "one short sentence, then the guide title on its own line, then a blank line, then the placeholder token {{URL}}. Nothing else."
}`

const CHECKER_PROMPT = `You check a practical guide written for people who are looking for a medical diagnosis. The guide is allowed to give practical steps (what to write down, bring, ask, follow up). It is NOT allowed to state medical facts, because it has no sources.

List every sentence in the guide that does any of these:
- states what a specific disease is, causes or looks like, or names a specific disease as a possibility for the reader;
- gives a statistic, rate, average, or any claim about how common or how long something is;
- states how accurate or reliable a medical test is, or what a specific test result means;
- says what a drug, supplement or treatment does, or names a drug;
- tells the reader what is wrong with them, or to start, stop or change a treatment;
- appeals to studies, research or experts for a factual claim.

General statements about how appointments, referrals, records and specialties work are fine. Advice to seek urgent care for alarming symptoms is fine.

Return JSON only: {"violations":[{"sentence":"the sentence, quoted exactly","why":"short reason"}]}. Return {"violations":[]} when there are none. Be strict.`

class GuideChecker extends BaseAgent {
  constructor() {
    // The limit covers the model's reasoning as well as its findings.
    super({ name: "guide-checker", model: MODELS.assistantChecker, temperature: 0, maxTokens: 8000, reasoningEffort: "low", systemPrompt: CHECKER_PROMPT })
  }
  run(prompt: string) {
    return this.callPlain(prompt)
  }
}

export interface GuideDraft extends GeneratedPost {
  /** What the checks found on the final draft. Empty when it passed. */
  problems: string[]
}

async function writeDraft(topic: GuideTopic, slug: string, fixes: string[]): Promise<GeneratedPost> {
  const fixBlock = fixes.length
    ? `\n\nYour previous draft was rejected. Fix every one of these and return the whole guide again:\n${fixes.map((f) => `- ${f}`).join("\n")}`
    : ""
  const res = await callAnthropic({
    model: WRITER_MODEL,
    systemPrompt: WRITER_PROMPT,
    userPrompt: `THE QUESTION THIS GUIDE ANSWERS: ${topic.question}\n\nWHAT TO COVER: ${topic.brief}\n\nThe eventual URL will be ${SITE}/blog/${slug} (use the {{URL}} placeholder in tweet2).${fixBlock}`,
    maxTokens: 7000,
    temperature: 0.6,
  })
  const c: any = res.content
  if (!c || typeof c !== "object" || !c.bodyMarkdown || !c.title) {
    throw new Error(`Guide writer did not return the expected JSON (got ${typeof c}). Raw: ${String(res.rawText).slice(0, 300)}`)
  }
  const body = String(c.bodyMarkdown).trim()
  return {
    title: String(c.title).trim(),
    description: String(c.description || "").trim().slice(0, 160),
    targetKeywords: Array.isArray(c.targetKeywords) ? c.targetKeywords.map(String) : [],
    bodyMarkdown: body,
    wordCount: body.split(/\s+/).filter(Boolean).length,
    tweet1: String(c.tweet1 || "").trim(),
    tweet2: String(c.tweet2 || "").trim(),
  }
}

/** Both checks on one draft. The model check failing to run counts as a failure: an unchecked guide is not published. */
async function problemsIn(post: GeneratedPost): Promise<string[]> {
  const problems = guideProblems(post.bodyMarkdown)
  try {
    const res = await new GuideChecker().run(`GUIDE TITLE: ${post.title}\n\nGUIDE:\n${post.bodyMarkdown}`)
    const violations: any[] = Array.isArray(res.content?.violations) ? res.content.violations : []
    for (const v of violations.slice(0, 12)) problems.push(`states a medical fact: "${String(v.sentence).slice(0, 220)}" (${String(v.why).slice(0, 120)})`)
  } catch (err: any) {
    problems.push(`the second check could not run (${err?.message || err})`)
  }
  return problems
}

/** Write a guide, check it, and rewrite once if the checks find anything. `problems` is empty when the result may be published. */
export async function generateGuide(topic: GuideTopic, slug: string): Promise<GuideDraft> {
  let post = await writeDraft(topic, slug, [])
  let problems = await problemsIn(post)
  if (problems.length > 0) {
    post = await writeDraft(topic, slug, problems)
    problems = await problemsIn(post)
  }
  return { ...post, problems }
}
