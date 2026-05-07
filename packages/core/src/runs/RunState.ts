export type StepStatus =
  | 'disabled'
  | 'pending'
  | 'awaiting_work'
  | 'awaiting_auto_review'
  | 'awaiting_review'
  | 'approved'
  | 'rejected';

export type RunStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface AutoReviewVerdict {
  decision: 'pass' | 'reject';
  reason: string;
  at: string;
  runner: string;
}

export interface StepRecord {
  stepIdx: number;
  agent: string;
  revision: number;
  status: StepStatus;
  startedAt?: string;
  finishedAt?: string;
  artifactsProduced: string[];
  feedback?: string;
  rejectReason?: string;
  autoReviewVerdict?: AutoReviewVerdict;
}

export interface RunState {
  schemaVersion: 1;
  runId: string;
  pipelineId: string;
  context: Record<string, string>;
  status: RunStatus;
  currentStepIdx: number;
  startedAt: string;
  updatedAt: string;
  steps: StepRecord[];
}

export function resolvePath(template: string, context: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z0-9_-]+)\}/g, (match, key) => context[key] || match);
}
