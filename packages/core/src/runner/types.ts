export interface RunnerContext {
  workspaceRoot: string;
  systemPrompt: string;
  message: string;
  env: Record<string, string>;
  model?: string;
  command?: string;
  timeoutMs?: number;
  fallbackModel?: string;
}

export interface RunnerResult {
  success: boolean;
  output: string;
  code?: number | null;
  model?: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    estimatedCost?: number;
  };
}

export interface AgentRunner {
  run(ctx: RunnerContext): Promise<RunnerResult>;
}

export class RunnerValidationError extends Error {
  constructor(message: string, public readonly runnerPath?: string) {
    super(runnerPath ? `[runner ${runnerPath}] ${message}` : message);
    this.name = 'RunnerValidationError';
  }
}
