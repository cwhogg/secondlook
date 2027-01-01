/**
 * Every AI model SecondLook calls, in one place. When a provider retires a
 * model, change it here — gpt-4.1-nano's retirement (2026-11-21) silently
 * broke every run because the id was hard-coded in two files.
 *
 * BENCHMARK stages change diagnostic accuracy: swap them only behind a
 * benchmark run. PINNED models are the measuring stick (grader, published
 * baselines): change them only together with a full re-grade.
 *
 * Testing framework stays Anthropic-only (see CLAUDE.md provider rule).
 */
export const MODELS = {
  // ---- Diagnostic pipeline (BENCHMARK) ----
  triage: 'gpt-5.4-mini',
  // OpenAI shut o3 down on 2026-12-11 (every specialist and the critic failed
  // until this change). gpt-6.3-astra is OpenAI's top reasoning model, priced
  // about as o3 was; measured 2026-12-13 on one specialist prompt at 36-43s
  // (o3's median was 42s). gpt-6.2-sol, the replacement OpenAI names for o3,
  // took 66s on the same prompt at a quarter of the price. NOT benchmarked:
  // no ranking comparison against o3 is possible now that o3 is gone.
  specialist: 'gpt-6.3-astra',
  critic: 'gpt-6.3-astra',
  broadener: 'claude-sonnet-5-5',
  claudeEvaluator: 'claude-opus-5-5',
  claudeSynth: 'claude-opus-5-5',
  claudeFinalizer: 'claude-opus-5-5',
  // Separate common-explanations track. Rates common conditions; never
  // touches the ranked list, so it is not a benchmark stage.
  commonReviewer: 'claude-opus-5-5',

  // ---- Pipeline wording / formatting ----
  narrative: 'claude-sonnet-5-5',
  report: 'gpt-5.4-mini',
  clarifier: 'claude-sonnet-5-5',

  // ---- Intake + document reading ----
  parseSymptoms: 'gpt-5.4-mini',
  // Review step only: does the history hold a test report whose results cannot be
  // told from the text? Never feeds the pipeline (app/api/intake-check).
  intakeCheck: 'gpt-5.4-mini',
  // Long uploads are limited by writing speed. gpt-6-luna with reasoning off
  // (openaiReasoningOff) wrote at 106-121 tok/s on 2026-12-24, about what
  // gpt-4.1 did; it replaced gpt-4.1, which OpenAI shuts down on 2027-01-14.
  documentVision: 'gpt-6-luna',

  // ---- Interview intake (lib/interview/) ----
  // Sits in front of the analysis and never changes it, so none of these is a
  // benchmark stage. The first read turns the opening words into terms for the
  // panel choice; the specialists write the questions; the selector keeps five.
  // NOT measured for accuracy: the comparison of interview-gathered histories
  // against full case descriptions has not been run (owner's decision, 2026-12-31).
  interviewFirstRead: 'gpt-5.4-mini',
  interviewSpecialist: 'gpt-6.3-astra',
  interviewSelector: 'gpt-5.4-mini',

  // ---- Integrative report ----
  // Limited by writing speed (gpt-5.4/5.5 at 50/39 tok/s pushed runs past
  // Vercel's limit). gpt-5.4-mini replaced gpt-4.1 on 2026-12-24 because it
  // writes the same kind of report: on 15 made-up outputs it suggested 22
  // supplements where gpt-4.1 suggested 23. gpt-6-luna and gpt-6.1-terra
  // suggested 2 and 0 and sent the reader to a clinician instead, which is a
  // different product; switching to them is the owner's decision.
  integrativeSpecialist: 'gpt-5.4-mini',
  integrativeSynth: 'claude-opus-5-5',

  // ---- Content + test harness (Anthropic) ----
  // Post-report assistant (lib/assistant/). The checker is deliberately a
  // different vendor's model from the writer, so the two do not share blind spots.
  assistantPlanner: 'claude-sonnet-5-5',
  assistantWriter: 'claude-opus-5-5',
  // gpt-6.2-sol at low effort since 2026-12-24 (gpt-4.1 shuts down 2027-01-14).
  // Not gpt-6-luna, OpenAI's named replacement: the checker is the last guard
  // on what a visitor reads, and Luna is the cheapest tier.
  assistantChecker: 'gpt-6.2-sol',

  // ---- Specialty knowledge bases (build scripts, scripts/specialty-kb/) ----
  // The scout only proposes what to search for. The extractor writes items from
  // fetched source text. Two reviewers from different vendors each confirm
  // every statement against the source, the second without seeing the first.
  kbScout: 'claude-opus-5-5',
  kbExtractor: 'claude-opus-5-5',
  kbReviewer: 'claude-opus-5-5',
  kbSecondReviewer: 'gpt-6.2-sol',

  harnessDefault: 'claude-sonnet-5-5',
  blogWriter: 'claude-sonnet-5-5',

  // ---- PINNED measuring stick ----
  grader: 'claude-opus-4-7',
  // Was o3 until its shutdown on 2026-12-11. Single-shot baselines recorded
  // before then are o3's and are not comparable with new ones.
  baselineOpenAI: 'gpt-6.3-astra',
  baselineClaude: 'claude-opus-4-7',
} as const;

export type ModelRole = keyof typeof MODELS;

/**
 * Shutdown dates a provider has announced for models named above. The daily
 * model check (app/api/cron/model-check) emails the owner from 30 days before.
 * Add an entry ('model-id': 'YYYY-MM-DD') when a provider announces a date;
 * remove it with the model. Empty since gpt-4.1 was replaced on 2026-12-24.
 */
export const MODEL_SHUTDOWNS: Record<string, string> = {};

/**
 * How a chat-completions request must be shaped for an OpenAI model.
 * Verified against the live API on 2026-11-21:
 * - o-series and gpt-5.5: reasoning models — developer role, no temperature,
 *   max_completion_tokens, optional reasoning_effort. gpt-5.5 additionally
 *   rejects function tools + reasoning_effort on /v1/chat/completions.
 * - gpt-5.4 / gpt-5.4-mini: accept temperature but only max_completion_tokens.
 * - gpt-4.x: temperature + max_tokens.
 */
export interface OpenAIStyle {
  reasoning: boolean;
  tokenParam: 'max_tokens' | 'max_completion_tokens';
  /** Function tools + reasoning_effort only work on /v1/responses. */
  toolsWithEffortNeedResponsesApi: boolean;
}

export function openaiStyle(model: string): OpenAIStyle {
  if (/^o\d/.test(model)) {
    return { reasoning: true, tokenParam: 'max_completion_tokens', toolsWithEffortNeedResponsesApi: false };
  }
  // gpt-6.x (verified 2026-12-13 on gpt-6.2-sol and gpt-6.3-astra): same rule as gpt-5.5 —
  // "Function tools with reasoning_effort are not supported ... in /v1/chat/completions".
  if (/^gpt-5\.5/.test(model) || /^gpt-6/.test(model)) {
    return { reasoning: true, tokenParam: 'max_completion_tokens', toolsWithEffortNeedResponsesApi: true };
  }
  if (/^gpt-5/.test(model)) {
    return { reasoning: false, tokenParam: 'max_completion_tokens', toolsWithEffortNeedResponsesApi: false };
  }
  return { reasoning: false, tokenParam: 'max_tokens', toolsWithEffortNeedResponsesApi: false };
}

/**
 * Turns reasoning off where the model allows it. gpt-6-luna and gpt-6.1-terra
 * accept reasoning_effort "none" (OpenAI's model page, 2026-12-24); the larger
 * gpt-6 models start at "low". Spread into a chat-completions body next to
 * openaiLimits. Empty for every other model.
 */
export function openaiReasoningOff(model: string): Record<string, string> {
  return /^gpt-6-luna|^gpt-6\.1-terra/.test(model) ? { reasoning_effort: 'none' } : {};
}

/** Token limit (+ temperature when accepted), to spread into a chat-completions body. */
export function openaiLimits(model: string, maxTokens: number, temperature?: number): Record<string, number> {
  const style = openaiStyle(model);
  const out: Record<string, number> = { [style.tokenParam]: maxTokens };
  if (!style.reasoning && temperature !== undefined) out.temperature = temperature;
  return out;
}

/**
 * Only Claude Sonnet/Haiku 4.x accept `temperature`. Opus 4.x and every
 * Claude 5.x model reject it ("temperature is deprecated for this model").
 */
export function claudeAcceptsTemperature(model: string): boolean {
  return /^claude-(sonnet|haiku)-4/.test(model);
}

/** Extra output room for Claude models whose thinking can't be turned off. */
const CLAUDE_THINKING_HEADROOM = 16000;

/**
 * Claude 5.x thinks by default and thinking tokens count against max_tokens;
 * the 4.x models these calls were written for did not think. Verified
 * 2026-11-21: a 350-token recap on Sonnet 5.5 spent 234 tokens thinking and
 * was cut off at 52 words; with thinking off it finished at 137 words.
 * - Sonnet 5.5: thinking off via { type: 'between_tools' } (no tools → no thinking).
 * - Haiku 5.5 / Sonnet 5: thinking off via { type: 'disabled' }.
 * - Opus 5.x / Fable: thinking can't be disabled — low effort (closest to the
 *   no-thinking Opus 4.7 these stages were tuned on, and fast enough: at medium
 *   an evaluator call ran past 150s twice on 2026-11-22) plus headroom so the
 *   visible answer keeps the caller's budget.
 */
export function claudeThinkingControl(
  model: string,
  maxTokens: number,
): { fields: Record<string, unknown>; maxTokens: number } {
  if (/^claude-sonnet-5-5/.test(model)) return { fields: { thinking: { type: 'between_tools' } }, maxTokens };
  if (/^claude-(haiku-5|sonnet-5)/.test(model)) return { fields: { thinking: { type: 'disabled' } }, maxTokens };
  if (/^claude-(opus-5|fable-5)/.test(model)) {
    return { fields: { output_config: { effort: 'low' } }, maxTokens: maxTokens + CLAUDE_THINKING_HEADROOM };
  }
  return { fields: {}, maxTokens };
}
