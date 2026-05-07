import type { AgentRunner, RunnerContext, RunnerResult } from './types';

export class GroqRunner implements AgentRunner {
  constructor(private readonly model = 'llama-3.3-70b-versatile', private readonly fallbackModel?: string) {}

  async run(ctx: RunnerContext): Promise<RunnerResult> {
    const apiKey = ctx.env.GROQ_API_KEY ?? process.env.GROQ_API_KEY;
    if (!apiKey) {
      return { success: false, output: 'GROQ_API_KEY is required for runner: groq' };
    }

    const model = ctx.model ?? ctx.env.GROQ_MODEL ?? this.model;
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
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: ctx.systemPrompt },
            { role: 'user', content: ctx.message || 'Run this step.' },
          ],
        }),
      });

      const body = await response.json() as Record<string, unknown>;
      const text = extractGroqText(body);
      const usage = extractGroqUsage(body);
      if (text) { process.stdout.write(text); }
      if (!response.ok) {
        return { success: false, output: text || JSON.stringify(body, null, 2), code: response.status, model, usage };
      }
      return { success: true, output: text || JSON.stringify(body, null, 2), code: response.status, model, usage };
    } catch (err) {
      const message = err instanceof Error && err.name === 'AbortError'
        ? `Groq request timed out after ${ctx.timeoutMs}ms`
        : err instanceof Error ? err.message : String(err);
      return { success: false, output: message, model };
    } finally {
      if (timer) { clearTimeout(timer); }
    }
  }
}

function extractGroqText(body: Record<string, unknown>): string {
  const choices = body.choices;
  if (!Array.isArray(choices)) { return ''; }
  return choices
    .map((choice) => {
      if (!choice || typeof choice !== 'object') { return ''; }
      const message = (choice as { message?: unknown }).message;
      if (!message || typeof message !== 'object') { return ''; }
      const content = (message as { content?: unknown }).content;
      return typeof content === 'string' ? content : '';
    })
    .filter(Boolean)
    .join('\n');
}

function extractGroqUsage(body: Record<string, unknown>): RunnerResult['usage'] {
  const usage = body.usage as Record<string, unknown> | undefined;
  if (!usage || typeof usage !== 'object') { return undefined; }
  const inputTokens = numberValue(usage.prompt_tokens);
  const outputTokens = numberValue(usage.completion_tokens);
  const totalTokens = numberValue(usage.total_tokens) ?? ((inputTokens ?? 0) + (outputTokens ?? 0) || undefined);
  return { inputTokens, outputTokens, totalTokens };
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}
