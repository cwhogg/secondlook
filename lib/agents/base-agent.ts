import { AgentConfig } from './types';
import { fetchWithResilience } from '../llm-retry';
import { openaiStyle } from '../models';
import type { SpecialistToolCall } from '../types';

export type LogCallback = (agent: string, phase: string, message: string) => void;

export interface LLMCallResult {
  content: any;
  tokensUsed: number;
  durationMs: number;
  model: string;
}

/** A lookup a model may call during `callWithToolLoop`. */
export interface AgentTool {
  name: string;
  description: string;
  /** JSON schema of the arguments. */
  parameters: Record<string, any>;
  /**
   * Runs the lookup. `text` goes back to the model. `query` (short) and
   * `results` (a count) go in the run's log. `rejected` says why a query was
   * refused before being sent anywhere.
   */
  run: (args: any) => Promise<{ text: string; results: number; query: string; rejected?: string }>;
}

export interface ToolLoopOptions {
  /** Lookups allowed across the whole call. */
  maxToolCalls: number;
  /** Rounds of lookups allowed (one round may hold several parallel lookups). */
  maxLookupTurns: number;
  /** After this long, no more lookups: the model is told to answer. */
  softDeadlineMs: number;
  /** After this long, the call fails. */
  hardDeadlineMs: number;
}

export interface ToolLoopResult extends LLMCallResult {
  toolCalls: SpecialistToolCall[];
  turns: number;
  /** Exact token counts summed over the turns (each turn re-sends the conversation so far). */
  tokensIn: number;
  tokensOut: number;
  /** The part of tokensIn the provider served from its prompt cache. */
  cachedTokensIn: number;
}

export abstract class BaseAgent {
  protected config: AgentConfig;

  /** Set this before pipeline execution to receive logs via SSE */
  static onLog: LogCallback | null = null;

  constructor(config: AgentConfig) {
    this.config = config;
  }

  /** Whether this agent uses a reasoning model (o-series, gpt-5.5). */
  private isReasoningModel(): boolean {
    return openaiStyle(this.config.model).reasoning;
  }

  get name(): string {
    return this.config.name;
  }

  get model(): string {
    return this.config.model;
  }

  private log(phase: string, message: string): void {
    console.log(`[${this.config.name}] ${phase}: ${message}`);
    BaseAgent.onLog?.(this.config.name, phase, message);
  }

  /**
   * Fetch with per-attempt timeout and retry on transient failures (429,
   * 5xx, overload, and network errors / timeouts). Delegates to the shared
   * resilience helper so OpenAI and Anthropic calls share one policy.
   */
  private async fetchWithRetry(url: string, init: RequestInit, maxRetries = 3, timeoutMs = 150_000): Promise<Response> {
    return fetchWithResilience(url, init, {
      maxRetries,
      timeoutMs,
      // A reasoning call that runs out of time is slow on this case, and asking again takes as long.
      // Measured 2026-12-24 on gpt-6.3-astra: in 4 of 22 benchmark cases the general internist timed
      // out four times in a row (ten minutes), which took the run past the 800-second limit of the
      // live route. Rate limits, server errors and dropped connections are still retried.
      retryOnTimeout: !this.isReasoningModel(),
      label: `openai:${this.config.model}`,
      onRetry: (info) =>
        this.log(
          'RETRY',
          `${info.status || info.error} — retrying in ${info.delayMs}ms (attempt ${info.attempt + 1}/${maxRetries})`,
        ),
    });
  }

  /**
   * Call OpenAI with structured output via function calling.
   */
  protected async callWithTools(
    userPrompt: string,
    tools: any[],
    toolChoice: any
  ): Promise<LLMCallResult> {
    const startTime = Date.now();
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY not configured');

    const reasoning = this.isReasoningModel();
    const requestBody: Record<string, any> = {
      model: this.config.model,
      messages: [
        { role: reasoning ? 'developer' : 'system', content: this.config.systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      tools,
      tool_choice: toolChoice,
    };

    if (reasoning) {
      requestBody.max_completion_tokens = this.config.maxTokens;
      if (this.config.reasoningEffort) {
        requestBody.reasoning_effort = this.config.reasoningEffort;
      }
    } else {
      requestBody.temperature = this.config.temperature;
      requestBody[openaiStyle(this.config.model).tokenParam] = this.config.maxTokens;
    }

    // gpt-5.5 rejects function tools + reasoning_effort on chat completions;
    // the same call works on /v1/responses (verified 2026-11-21).
    const useResponses =
      reasoning && !!this.config.reasoningEffort && openaiStyle(this.config.model).toolsWithEffortNeedResponsesApi;

    this.log('REQUEST', `callWithTools — model: ${this.config.model}${reasoning ? ` (reasoning, effort: ${this.config.reasoningEffort || 'default'})` : ''}`);
    this.log('SYSTEM_PROMPT', this.config.systemPrompt);
    this.log('USER_PROMPT', userPrompt);
    this.log('TOOLS', JSON.stringify(tools.map((t: any) => t.function?.name || t.name || 'unknown')));

    // One call that writes the whole answer: a reasoning model gets five minutes, once (see fetchWithRetry).
    const singleCallTimeoutMs = reasoning ? 300_000 : 150_000;
    const response = await this.fetchWithRetry(
      useResponses ? 'https://api.openai.com/v1/responses' : 'https://api.openai.com/v1/chat/completions',
      {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(useResponses ? toResponsesRequest(requestBody) : requestBody),
    }, 3, singleCallTimeoutMs);

    if (!response.ok) {
      const errorText = await response.text();
      this.log('ERROR', `${response.status}: ${errorText}`);
      throw new Error(`OpenAI API error ${response.status}: ${errorText.substring(0, 500)}`);
    }

    let raw = await response.json();
    if (useResponses && !(raw.output || []).some((o: any) => o.type === 'function_call')) {
      // 'auto' (see toResponsesRequest) occasionally yields a text answer; retry once forcing a tool call.
      this.log('RETRY', 'no tool call under tool_choice=auto — retrying with required');
      const retry = await this.fetchWithRetry('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...toResponsesRequest(requestBody), tool_choice: 'required' }),
      });
      if (retry.ok) raw = await retry.json();
    }
    const data = useResponses ? responsesToChatShape(raw) : raw;
    const durationMs = Date.now() - startTime;

    this.log('RESPONSE', `${durationMs}ms, ${data.usage?.total_tokens || '?'} tokens`);
    this.log('RESPONSE_BODY', JSON.stringify(data.choices[0]?.message, null, 2));
    this.log('USAGE', JSON.stringify(data.usage));
    if (data.usage?.completion_tokens_details?.reasoning_tokens) {
      this.log('REASONING_TOKENS', `${data.usage.completion_tokens_details.reasoning_tokens} reasoning tokens`);
    }

    const toolCall = data.choices[0]?.message?.tool_calls?.[0];
    const hasToolCall = !!toolCall?.function?.arguments;

    let content: any = undefined;
    let parseError: string | undefined;
    if (hasToolCall) {
      try {
        content = JSON.parse(toolCall.function.arguments);
      } catch (err) {
        parseError = String(err);
      }
    }

    // Persist call into per-pipeline log BEFORE any throw so empty/failed
    // responses are diagnosable (finish_reason, token counts, raw text).
    try {
      const { pushLlmCall } = require('../pipeline/llm-call-log');
      pushLlmCall({
        agentName: this.config.name,
        provider: 'openai',
        model: data.model || this.config.model,
        reasoningEffort: this.config.reasoningEffort,
        temperature: reasoning ? undefined : this.config.temperature,
        maxTokens: this.config.maxTokens,
        systemPrompt: this.config.systemPrompt,
        userPrompt,
        toolNames: tools.map((t: any) => t.function?.name || t.name || 'unknown'),
        toolChoice: typeof toolChoice === 'string' ? toolChoice : (toolChoice?.function?.name || 'auto'),
        rawResponseText: data.choices?.[0]?.message?.content || undefined,
        structuredOutput: content,
        reasoningTokens: data.usage?.completion_tokens_details?.reasoning_tokens,
        finishReason: data.choices?.[0]?.finish_reason,
        tokensIn: data.usage?.prompt_tokens,
        tokensOut: data.usage?.completion_tokens,
        durationMs,
        error: !hasToolCall ? 'No tool call in response' : parseError,
      });
    } catch { /* logger optional; never break the pipeline */ }

    if (!hasToolCall) {
      throw new Error(`No tool call in response from ${this.config.name}`);
    }
    if (parseError) {
      throw new Error(`Failed to parse tool call arguments from ${this.config.name}: ${parseError}`);
    }

    return {
      content,
      tokensUsed: data.usage?.total_tokens || 0,
      durationMs,
      model: data.model || this.config.model,
    };
  }

  /**
   * Call OpenAI with lookup tools the model may use over several turns, ending
   * in one structured answer (the `finalTool`, the same function
   * `callWithTools` forces). Runs on /v1/responses, the only endpoint where the
   * gpt-6.x reasoning models accept function tools with a reasoning effort
   * (verified 2026-12-13). Nothing is stored at OpenAI (`store: false`); the
   * model's reasoning is carried between turns as encrypted items.
   *
   * The model decides whether to look anything up. Lookups stop when
   * `maxToolCalls` or `softDeadlineMs` is reached, or after `maxLookupTurns`
   * rounds: the model is then told to answer with what it has. Past
   * `hardDeadlineMs` the call fails, and the caller drops the agent as it
   * would for any other failure.
   */
  protected async callWithToolLoop(
    userPrompt: string,
    lookupTools: AgentTool[],
    finalTool: { type: 'function'; function: { name: string; description?: string; parameters: Record<string, any> } },
    opts: ToolLoopOptions,
  ): Promise<ToolLoopResult> {
    const startTime = Date.now();
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY not configured');

    const reasoning = this.isReasoningModel();
    const instructionRole = reasoning ? 'developer' : 'system';
    const finalName = finalTool.function.name;
    const asResponsesTool = (fn: { name: string; description?: string; parameters: Record<string, any> }) => ({
      type: 'function',
      name: fn.name,
      description: fn.description,
      parameters: fn.parameters,
      strict: false,
    });
    const lookupDefs = lookupTools.map(asResponsesTool);
    const finalDef = asResponsesTool(finalTool.function);

    const input: any[] = [
      { role: instructionRole, content: this.config.systemPrompt },
      { role: 'user', content: userPrompt },
    ];
    const toolCalls: SpecialistToolCall[] = [];
    let tokensIn = 0;
    let tokensOut = 0;
    let cachedTokensIn = 0;
    let model = this.config.model;
    let lookupsOpen = lookupTools.length > 0;
    let lookupTurns = 0;
    let requireCall = false;

    this.log('REQUEST', `callWithToolLoop — model: ${this.config.model}, tools: ${lookupTools.map((t) => t.name).join(', ') || 'none'}`);
    this.log('SYSTEM_PROMPT', this.config.systemPrompt);
    this.log('USER_PROMPT', userPrompt);

    // One turn per lookup round, one for the answer, one spare for a text reply that has to be re-asked.
    const maxTurns = opts.maxLookupTurns + 2;
    for (let turn = 1; turn <= maxTurns; turn++) {
      const elapsed = Date.now() - startTime;
      if (elapsed > opts.hardDeadlineMs) {
        throw new Error(`${this.config.name}: tool loop timed out after ${Math.round(elapsed / 1000)}s`);
      }
      if (lookupsOpen && (toolCalls.length >= opts.maxToolCalls || elapsed > opts.softDeadlineMs || lookupTurns >= opts.maxLookupTurns)) {
        lookupsOpen = false;
        input.push({ role: instructionRole, content: `No further lookups are available. Give your final answer now by calling ${finalName}.` });
      }

      const body: Record<string, any> = {
        model: this.config.model,
        input,
        tools: lookupsOpen ? [...lookupDefs, finalDef] : [finalDef],
        // 'auto', not a forced function: forcing one makes these models skip
        // reasoning (see toResponsesRequest). 'required' only after a text reply.
        tool_choice: requireCall ? 'required' : 'auto',
        max_output_tokens: this.config.maxTokens,
        store: false,
      };
      if (reasoning) {
        body.include = ['reasoning.encrypted_content'];
        if (this.config.reasoningEffort) body.reasoning = { effort: this.config.reasoningEffort };
      } else {
        body.temperature = this.config.temperature;
      }

      const turnStart = Date.now();
      const response = await this.fetchWithRetry('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const errorText = await response.text();
        this.log('ERROR', `${response.status}: ${errorText}`);
        throw new Error(`OpenAI API error ${response.status}: ${errorText.substring(0, 500)}`);
      }
      const raw = await response.json();
      const output: any[] = raw.output || [];
      model = raw.model || model;
      tokensIn += raw.usage?.input_tokens || 0;
      tokensOut += raw.usage?.output_tokens || 0;
      cachedTokensIn += raw.usage?.input_tokens_details?.cached_tokens || 0;

      const calls = output.filter((o) => o.type === 'function_call');
      const finalCall = calls.find((c) => c.name === finalName);
      const lookups = calls.filter((c) => c.name !== finalName);

      let content: any;
      let parseError: string | undefined;
      if (finalCall) {
        try {
          content = JSON.parse(finalCall.arguments);
        } catch (err) {
          parseError = String(err);
        }
      }
      const incomplete = raw.status === 'incomplete' ? raw.incomplete_details?.reason || 'incomplete' : undefined;
      const noCall = calls.length === 0;

      this.log('RESPONSE', `turn ${turn}: ${Date.now() - turnStart}ms, ${raw.usage?.total_tokens || '?'} tokens, ${finalCall ? 'final answer' : `${lookups.length} lookup(s)`}`);
      try {
        const { pushLlmCall } = require('../pipeline/llm-call-log');
        pushLlmCall({
          agentName: `${this.config.name} (turn ${turn})`,
          provider: 'openai',
          model,
          reasoningEffort: this.config.reasoningEffort,
          maxTokens: this.config.maxTokens,
          systemPrompt: turn === 1 ? this.config.systemPrompt : '(as turn 1)',
          userPrompt: turn === 1 ? userPrompt : `(as turn 1, plus ${toolCalls.length} lookup result(s))`,
          toolNames: body.tools.map((t: any) => t.name),
          toolChoice: body.tool_choice,
          rawResponseText: lookups.length ? lookups.map((c) => `${c.name}(${c.arguments})`).join('\n') : undefined,
          structuredOutput: content,
          reasoningTokens: raw.usage?.output_tokens_details?.reasoning_tokens,
          finishReason: incomplete || (finalCall ? 'tool_calls' : lookups.length ? 'lookups' : 'stop'),
          tokensIn: raw.usage?.input_tokens,
          tokensOut: raw.usage?.output_tokens,
          durationMs: Date.now() - turnStart,
          error: parseError || (incomplete && !finalCall ? `incomplete: ${incomplete}` : undefined),
        });
      } catch { /* logger optional; never break the pipeline */ }

      if (finalCall) {
        if (parseError) throw new Error(`Failed to parse tool call arguments from ${this.config.name}: ${parseError}`);
        return {
          content,
          tokensUsed: tokensIn + tokensOut,
          durationMs: Date.now() - startTime,
          model,
          toolCalls,
          turns: turn,
          tokensIn,
          tokensOut,
          cachedTokensIn,
        };
      }
      if (incomplete) throw new Error(`${this.config.name}: response incomplete (${incomplete}) before a final answer`);

      // Keep what the model produced this turn (its reasoning and its calls) in the conversation.
      input.push(...output);

      if (noCall) {
        // A text reply instead of a call: ask once more, and this time a call is required.
        if (requireCall) throw new Error(`No tool call in response from ${this.config.name}`);
        requireCall = true;
        lookupsOpen = false;
        input.push({ role: instructionRole, content: `Give your answer by calling ${finalName}.` });
        continue;
      }

      lookupTurns++;
      const room = Math.max(0, opts.maxToolCalls - toolCalls.length);
      const results: Array<{ call: any; text: string; log: SpecialistToolCall | null }> = await Promise.all(
        lookups.map(async (call, i) => {
          if (i >= room) return { call, text: 'Not run: the lookup limit for this case has been reached.', log: null };
          const tool = lookupTools.find((t) => t.name === call.name);
          const t0 = Date.now();
          if (!tool) return { call, text: `Unknown tool ${call.name}.`, log: { tool: call.name, query: '', results: 0, durationMs: 0, turn, error: 'unknown tool' } };
          try {
            const r = await tool.run(JSON.parse(call.arguments || '{}'));
            return {
              call,
              text: r.text,
              log: { tool: tool.name, query: r.query, results: r.results, durationMs: Date.now() - t0, turn, ...(r.rejected ? { rejected: r.rejected } : {}) },
            };
          } catch (err: any) {
            const msg = String(err?.message || err).slice(0, 160);
            return { call, text: `Lookup failed: ${msg}`, log: { tool: tool.name, query: String(call.arguments || '').slice(0, 200), results: 0, durationMs: Date.now() - t0, turn, error: msg } };
          }
        }),
      );
      for (const r of results) {
        if (r.log) toolCalls.push(r.log);
        input.push({ type: 'function_call_output', call_id: r.call.call_id, output: r.text });
      }
      this.log('TOOLS', results.map((r) => (r.log ? `${r.log.tool}(${r.log.query}) → ${r.log.results}${r.log.error ? ` ERROR ${r.log.error}` : ''}${r.log.rejected ? ` REJECTED ${r.log.rejected}` : ''}` : 'skipped')).join(' | '));
    }
    throw new Error(`${this.config.name}: tool loop ended without a final answer`);
  }

  /**
   * Call OpenAI expecting a plain text/JSON response (no function calling).
   */
  protected async callPlain(userPrompt: string): Promise<LLMCallResult> {
    const startTime = Date.now();
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY not configured');

    const reasoning = this.isReasoningModel();
    const requestBody: Record<string, any> = {
      model: this.config.model,
      messages: [
        { role: reasoning ? 'developer' : 'system', content: this.config.systemPrompt },
        { role: 'user', content: reasoning ? userPrompt + '\n\nRespond with valid JSON only.' : userPrompt },
      ],
    };

    if (reasoning) {
      requestBody.max_completion_tokens = this.config.maxTokens;
      if (this.config.reasoningEffort) {
        requestBody.reasoning_effort = this.config.reasoningEffort;
      }
    } else {
      requestBody.temperature = this.config.temperature;
      requestBody[openaiStyle(this.config.model).tokenParam] = this.config.maxTokens;
      requestBody.response_format = { type: 'json_object' };
    }

    this.log('REQUEST', `callPlain — model: ${this.config.model}${reasoning ? ` (reasoning, effort: ${this.config.reasoningEffort || 'default'})` : ''}`);
    this.log('SYSTEM_PROMPT', this.config.systemPrompt);
    this.log('USER_PROMPT', userPrompt);

    const response = await this.fetchWithRetry('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorText = await response.text();
      this.log('ERROR', `${response.status}: ${errorText}`);
      throw new Error(`OpenAI API error ${response.status}: ${errorText.substring(0, 500)}`);
    }

    const data = await response.json();
    const durationMs = Date.now() - startTime;
    const rawContent = data.choices[0]?.message?.content;

    this.log('RESPONSE', `${durationMs}ms, ${data.usage?.total_tokens || '?'} tokens`);
    this.log('RESPONSE_BODY', rawContent);
    this.log('USAGE', JSON.stringify(data.usage));
    if (data.usage?.completion_tokens_details?.reasoning_tokens) {
      this.log('REASONING_TOKENS', `${data.usage.completion_tokens_details.reasoning_tokens} reasoning tokens`);
    }

    let content: any;
    try {
      content = JSON.parse(rawContent);
    } catch {
      content = rawContent;
    }

    try {
      const { pushLlmCall } = require('../pipeline/llm-call-log');
      pushLlmCall({
        agentName: this.config.name,
        provider: 'openai',
        model: data.model || this.config.model,
        reasoningEffort: this.config.reasoningEffort,
        temperature: reasoning ? undefined : this.config.temperature,
        maxTokens: this.config.maxTokens,
        systemPrompt: this.config.systemPrompt,
        userPrompt,
        rawResponseText: rawContent,
        structuredOutput: content,
        reasoningTokens: data.usage?.completion_tokens_details?.reasoning_tokens,
        finishReason: data.choices?.[0]?.finish_reason,
        tokensIn: data.usage?.prompt_tokens,
        tokensOut: data.usage?.completion_tokens,
        durationMs,
      });
    } catch { /* logger optional */ }

    return {
      content,
      tokensUsed: data.usage?.total_tokens || 0,
      durationMs,
      model: data.model || this.config.model,
    };
  }
}

/** Chat-completions tool request → /v1/responses request (same model, prompt, tools, effort). */
function toResponsesRequest(body: Record<string, any>): Record<string, any> {
  const fnChoice = body.tool_choice?.function?.name;
  return {
    model: body.model,
    input: body.messages,
    // strict:false keeps today's non-strict JSON-schema behavior.
    tools: (body.tools || []).map((t: any) => ({ type: 'function', ...t.function, strict: false })),
    // Forcing a named function makes gpt-5.5 skip reasoning entirely (0 reasoning
    // tokens; 'required' ~100, 'auto' ~500 on the same case, 2026-11-21). With a
    // single tool, 'auto' keeps full reasoning; callWithTools retries with
    // 'required' if no tool call comes back.
    tool_choice: fnChoice ? (body.tools?.length === 1 ? 'auto' : { type: 'function', name: fnChoice }) : body.tool_choice,
    max_output_tokens: body.max_completion_tokens,
    reasoning: { effort: body.reasoning_effort },
  };
}

/** /v1/responses result → the chat-completions fields callWithTools reads. */
function responsesToChatShape(r: any): any {
  const call = (r.output || []).find((o: any) => o.type === 'function_call');
  const text = (r.output || [])
    .filter((o: any) => o.type === 'message')
    .flatMap((o: any) => o.content || [])
    .map((c: any) => c.text || '')
    .join('');
  return {
    model: r.model,
    choices: [
      {
        message: {
          content: text || null,
          tool_calls: call ? [{ type: 'function', function: { name: call.name, arguments: call.arguments } }] : undefined,
        },
        finish_reason: r.status === 'incomplete' ? (r.incomplete_details?.reason === 'max_output_tokens' ? 'length' : r.incomplete_details?.reason) : call ? 'tool_calls' : 'stop',
      },
    ],
    usage: {
      prompt_tokens: r.usage?.input_tokens,
      completion_tokens: r.usage?.output_tokens,
      total_tokens: r.usage?.total_tokens,
      completion_tokens_details: { reasoning_tokens: r.usage?.output_tokens_details?.reasoning_tokens },
    },
  };
}
