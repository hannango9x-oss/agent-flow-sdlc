import chalk from 'chalk';
import {
  RunStateStore,
  WorkspaceLoader,
  type RunState,
  type PipelineConfig,
  type AgentConfig,
  type StepStatus,
} from '@agentflow/core';

export function requireRun(root: string, runId: string): RunState {
  const state = RunStateStore.load(root, runId);
  if (!state) {
    console.error(chalk.red(`Run "${runId}" not found.`));
    process.exit(1);
  }
  return state;
}

export function requirePipeline(root: string, pipelineId: string): PipelineConfig {
  const ws = WorkspaceLoader.load(root);
  const pipeline = ws.config.pipelines.find((p) => p.id === pipelineId);
  if (!pipeline) {
    console.error(chalk.red(`Pipeline "${pipelineId}" not found.`));
    process.exit(1);
  }
  return pipeline;
}

export function parseContext(raw?: string): Record<string, string> {
  if (!raw) { return {}; }
  const out: Record<string, string> = {};
  for (const pair of raw.split(',')) {
    if (!pair.trim()) { continue; }
    const idx = pair.indexOf('=');
    if (idx < 1) {
      console.error(chalk.red(`Invalid context pair "${pair}". Expected key=value.`));
      process.exit(1);
    }
    out[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return out;
}

export function loadAgentPrompt(ws: ReturnType<typeof WorkspaceLoader.load>, agent: AgentConfig): string {
  return agent.skills.map((id) => ws.skills.load(id)).join('\n\n---\n\n');
}

export function printRun(state: RunState): void {
  console.log(`\n${chalk.bold(state.runId)} ${chalk.dim(state.pipelineId)} ${state.status === 'completed' ? chalk.green(state.status) : chalk.yellow(state.status)}`);
  for (const step of state.steps) {
    const marker = step.stepIdx === state.currentStepIdx && state.status === 'running' ? '>' : ' ';
    const rev = step.revision > 1 ? chalk.dim(` rev${step.revision}`) : '';
    const reason = step.rejectReason ? chalk.red(` ${step.rejectReason}`) : '';
    console.log(` ${marker} ${step.stepIdx}. ${step.agent.padEnd(18)} ${step.status}${rev}${reason}`);
  }
  console.log();
}

export function colorStatus(status: string): string {
  switch (status) {
    case 'completed':
    case 'approved':
      return chalk.green(status);
    case 'failed':
    case 'rejected':
      return chalk.red(status);
    case 'awaiting_review':
    case 'awaiting_auto_review':
      return chalk.cyan(status);
    case 'awaiting_work':
      return chalk.yellow(status);
    case 'disabled':
    case 'pending':
      return chalk.dim(status);
    default:
      return status;
  }
}

export function requireStepIdx(state: RunState, step: string): number {
  const numeric = Number(step);
  if (Number.isInteger(numeric) && String(numeric) === step && numeric >= 0 && numeric < state.steps.length) {
    return numeric;
  }
  const idx = state.steps.findIndex((s) => s.agent === step);
  if (idx >= 0) { return idx; }
  console.error(chalk.red(`Step "${step}" not found in run "${state.runId}".`));
  console.error(chalk.dim(`Available: ${state.steps.map((s) => `${s.stepIdx}:${s.agent}`).join(', ')}`));
  process.exit(1);
}

export const VALID_STEP_STATUSES: StepStatus[] = [
  'disabled',
  'pending',
  'awaiting_work',
  'awaiting_auto_review',
  'awaiting_review',
  'approved',
  'rejected',
];
