import type { AgentRunner, RunnerContext, RunnerResult } from './types';

export class AnthropicRunner implements AgentRunner {
  constructor(private readonly model = 'claude-sonnet-4-5', private readonly fallbackModel?: string) {}

  async run(ctx: RunnerContext): Promise<RunnerResult> {
    const apiKey = ctx.env.ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return { success: false, output: 'ANTHROPIC_API_KEY is required for runner: anthropic' };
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
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: ctx.systemPrompt,
        messages: [{ role: 'user', content: ctx.message || 'Run this step.' }],
      }),
    });

    const body = await response.json() as Record<string, unknown>;
    const text = extractAnthropicText(body);
    const usage = extractAnthropicUsage(body);
    if (text) { process.stdout.write(text); }
    if (!response.ok) {
      return { success: false, output: text || JSON.stringify(body, null, 2), code: response.status, model, usage };
    }
    return { success: true, output: text || JSON.stringify(body, null, 2), code: response.status, model, usage };
    } catch (err) {
      const message = err instanceof Error && err.name === 'AbortError'
        ? `Anthropic request timed out after ${ctx.timeoutMs}ms`
        : err instanceof Error ? err.message : String(err);
      return { success: false, output: message, model };
    } finally {
      if (timer) { clearTimeout(timer); }
    }
  }
}

function extractAnthropicText(body: Record<string, unknown>): string {
  const content = body.content;
  if (!Array.isArray(content)) { return ''; }
  return content
    .map((block) => block && typeof block === 'object' && typeof (block as { text?: unknown }).text === 'string'
      ? (block as { text: string }).text
      : '')
    .filter(Boolean)
    .join('\n');
}

function extractAnthropicUsage(body: Record<string, unknown>): RunnerResult['usage'] {
  const usage = body.usage as Record<string, unknown> | undefined;
  if (!usage || typeof usage !== 'object') { return undefined; }
  const inputTokens = numberValue(usage.input_tokens);
  const outputTokens = numberValue(usage.output_tokens);
  const totalTokens = (inputTokens ?? 0) + (outputTokens ?? 0) || undefined;
  return { inputTokens, outputTokens, totalTokens };
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}
