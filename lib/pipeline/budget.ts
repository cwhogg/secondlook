// Cost estimates per 1K tokens (in cents) — approximate as of 2026
const MODEL_COSTS: Record<string, { input: number; output: number }> = {
  'gpt-4.1': { input: 0.2, output: 0.8 },
  'gpt-4.1-mini': { input: 0.04, output: 0.16 },
  'gpt-4.1-nano': { input: 0.01, output: 0.04 },
  'gpt-4o': { input: 0.25, output: 1.0 },
  'gpt-4o-mini': { input: 0.015, output: 0.06 },
  'o3': { input: 1.0, output: 4.0 },
  'o4-mini': { input: 0.11, output: 0.44 },
  // 2026-11 prices from third-party aggregators (OpenAI/Anthropic pages not
  // checked directly) — estimates for the budget cap, not billing.
  'gpt-5.4': { input: 0.25, output: 1.5 },
  'gpt-5.4-mini': { input: 0.075, output: 0.45 },
  'gpt-5.5': { input: 0.5, output: 3.0 },
  // 2026-12-13, from OpenAI's model pages ($ per 1M: sol 2 / 10, astra 8 / 40).
  'gpt-6-luna': { input: 0.01, output: 0.05 },
  'gpt-6.2-sol': { input: 0.2, output: 1.0 },
  'gpt-6.3-astra': { input: 0.8, output: 4.0 },
  'claude-opus-5-5': { input: 0.4, output: 2.0 },
  'claude-sonnet-5-5': { input: 0.2, output: 1.0 },
  'claude-haiku-5-5': { input: 0.01, output: 0.05 },
};

export class BudgetTracker {
  private totalTokens = 0;
  private stages: Array<{ model: string; tokens: number; estimatedCostCents: number }> = [];

  addUsage(model: string, tokensUsed: number): void {
    // Providers sometimes answer with a dated id ("gpt-5.4-mini-2026-03-17"); price it as its base model.
    const costs = MODEL_COSTS[model] || MODEL_COSTS[model.replace(/-\d{4}-\d{2}-\d{2}$/, '')] || MODEL_COSTS['gpt-4.1'];
    // Rough estimate: assume 60% input, 40% output
    const inputTokens = tokensUsed * 0.6;
    const outputTokens = tokensUsed * 0.4;
    const costCents = (inputTokens / 1000) * costs.input + (outputTokens / 1000) * costs.output;

    this.totalTokens += tokensUsed;
    this.stages.push({ model, tokens: tokensUsed, estimatedCostCents: costCents });
  }

  /**
   * For calls whose input and output counts are known. A multi-turn call
   * re-sends its conversation each turn, so it is far more input-heavy than
   * the 60/40 guess in addUsage. Cached input is priced as ordinary input
   * (the cached rate is not in the price table), so this is an upper bound.
   */
  addUsageExact(model: string, inputTokens: number, outputTokens: number): void {
    const costs = MODEL_COSTS[model] || MODEL_COSTS[model.replace(/-\d{4}-\d{2}-\d{2}$/, '')] || MODEL_COSTS['gpt-4.1'];
    const costCents = (inputTokens / 1000) * costs.input + (outputTokens / 1000) * costs.output;
    this.totalTokens += inputTokens + outputTokens;
    this.stages.push({ model, tokens: inputTokens + outputTokens, estimatedCostCents: costCents });
  }

  estimatedCostCents(): number {
    return this.stages.reduce((sum, s) => sum + s.estimatedCostCents, 0);
  }

  totalTokensUsed(): number {
    return this.totalTokens;
  }

  estimatedCostDollars(): number {
    return this.estimatedCostCents() / 100;
  }

  getSummary(): { totalTokens: number; totalCostCents: number; stages: Array<{ model: string; tokens: number; estimatedCostCents: number }> } {
    return {
      totalTokens: this.totalTokens,
      totalCostCents: Math.round(this.estimatedCostCents() * 100) / 100,
      stages: this.stages,
    };
  }
}
