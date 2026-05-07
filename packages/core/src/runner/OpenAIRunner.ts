import type { AgentRunner, RunnerContext, RunnerResult } from './types';

export class OpenAIRunner implements AgentRunner {
  constructor(private readonly model = 'gpt-5.4-mini', private readonly fallbackModel?: string) {}

  async run(ctx: RunnerContext): Promise<RunnerResult> {
    const apiKey = ctx.env.OPENAI_API_KEY ?? process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return { success: false, output: 'OPENAI_API_KEY is required for runner: openai' };
    }

    const model = ctx.model ?? this.model;
    const first = await this.call(ctx, apiKey, model);
    if (!first.success && (ctx.fallbackModel || this.fallbackModel)) {
      const fallback = ctx.fallbackModel || this.fallbackModel;
      if (fallback && fallback !== model) { return this.call(ctx, apiKey, fallback); }
    }
    return first;
  }

  private async call(ctx: RunnerContext, apiKey: string, model: string): Promise<RunnerResult> {
    const controller = new AbortController();
    const timer = ctx.timeoutMs ? setTimeout(() => controller.abort(), ctx.timeoutMs) : null;
    try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        instructions: ctx.systemPrompt,
        input: ctx.message || 'Run this step.',
      }),
    });

    const body = await response.json() as Record<string, unknown>;
    const text = extractOpenAIText(body);
    const usage = extractOpenAIUsage(body);
    if (text) { process.stdout.write(text); }
    if (!response.ok) {
      return { success: false, output: text || JSON.stringify(body, null, 2), code: response.status, model, usage };
    }
    return { success: true, output: text || JSON.stringify(body, null, 2), code: response.status, model, usage };
    } catch (err) {
      const message = err instanceof Error && err.name === 'AbortError'
        ? `OpenAI request timed out after ${ctx.timeoutMs}ms`
        : err instanceof Error ? err.message : String(err);
      return { success: false, output: message, model };
    } finally {
      if (timer) { clearTimeout(timer); }
    }
  }
}

function extractOpenAIText(body: Record<string, unknown>): string {
  if (typeof body.output_text === 'string') { return body.output_text; }
  const output = body.output;
  if (!Array.isArray(output)) { return ''; }
  const parts: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== 'object') { continue; }
    const content = (item as { content?: unknown }).content;
    if (!Array.isArray(content)) { continue; }
    for (const block of content) {
      if (block && typeof block === 'object' && typeof (block as { text?: unknown }).text === 'string') {
        parts.push((block as { text: string }).text);
      }
    }
  }
  return parts.join('\n');
}

function extractOpenAIUsage(body: Record<string, unknown>): RunnerResult['usage'] {
  const usage = body.usage as Record<string, unknown> | undefined;
  if (!usage || typeof usage !== 'object') { return undefined; }
  const inputTokens = numberValue(usage.input_tokens);
  const outputTokens = numberValue(usage.output_tokens);
  const totalTokens = numberValue(usage.total_tokens) ?? ((inputTokens ?? 0) + (outputTokens ?? 0) || undefined);
  return { inputTokens, outputTokens, totalTokens };
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}
