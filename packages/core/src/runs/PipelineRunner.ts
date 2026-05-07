import * as fs from 'fs';
import * as path from 'path';
import type { PipelineConfig } from '../schema/WorkspaceSchema';
import { normalizeStep } from '../schema/WorkspaceSchema';
import type { AutoReviewVerdict, RunState, StepRecord } from './RunState';
import { resolvePath } from './RunState';

export class PipelineRunError extends Error {
  constructor(message: string, public readonly missing?: string[]) {
    super(message);
    this.name = 'PipelineRunError';
  }
}

export function startRun(args: { runId: string; pipeline: PipelineConfig; context: Record<string, string> }): RunState {
  const now = new Date().toISOString();
  const steps = args.pipeline.steps.map((step, idx): StepRecord => {
    const normalized = normalizeStep(step);
    return {
      stepIdx: idx,
      agent: normalized.agent,
      revision: 1,
      status: normalized.enabled ? 'pending' : 'disabled',
      artifactsProduced: [],
    };
  });
  const first = nextRunnableStep(steps, -1);
  if (first < 0) { throw new PipelineRunError(`Pipeline "${args.pipeline.id}" has no enabled steps`); }
  steps[first].status = 'awaiting_work';
  steps[first].startedAt = now;

  return {
    schemaVersion: 1,
    runId: args.runId,
    pipelineId: args.pipeline.id,
    context: { ...args.context },
    status: 'running',
    currentStepIdx: first,
    startedAt: now,
    updatedAt: now,
    steps,
  };
}

export function canStartStep(args: { state: RunState; pipeline: PipelineConfig; workspaceRoot: string; stepIdx?: number }): { ok: true } | { ok: false; missing: string[] } {
  const idx = args.stepIdx ?? args.state.currentStepIdx;
  const norm = normalizeStep(args.pipeline.steps[idx]);
  const missing = missingPaths(args.workspaceRoot, norm.requires, args.state.context);
  return missing.length ? { ok: false, missing } : { ok: true };
}

export function markStepDone(args: { state: RunState; pipeline: PipelineConfig; workspaceRoot: string }): RunState {
  const { state, pipeline, workspaceRoot } = args;
  const idx = state.currentStepIdx;
  const step = state.steps[idx];
  if (!step || step.status !== 'awaiting_work') {
    throw new PipelineRunError(`Current step is not awaiting_work`);
  }
  const norm = normalizeStep(pipeline.steps[idx]);
  const missing = [
    ...missingPaths(workspaceRoot, norm.requires, state.context),
    ...missingPaths(workspaceRoot, norm.produces, state.context),
  ];
  if (missing.length) { throw new PipelineRunError(`Step "${step.agent}" is missing required artifacts`, missing); }

  const next = clone(state);
  const nextStep = next.steps[idx];
  nextStep.artifactsProduced = norm.produces.map((p) => resolvePath(p, state.context));
  nextStep.autoReviewVerdict = undefined;

  if (norm.auto_review) {
    nextStep.status = 'awaiting_auto_review';
    return next;
  }
  if (norm.human_review) {
    nextStep.status = 'awaiting_review';
    return next;
  }
  return advance(next, pipeline);
}

export function submitAutoReviewVerdict(args: { state: RunState; pipeline: PipelineConfig; verdict: AutoReviewVerdict }): RunState {
  const { state, pipeline, verdict } = args;
  const step = state.steps[state.currentStepIdx];
  if (!step || step.status !== 'awaiting_auto_review') {
    throw new PipelineRunError(`Current step is not awaiting_auto_review`);
  }
  const next = clone(state);
  const nextStep = next.steps[next.currentStepIdx];
  nextStep.autoReviewVerdict = verdict;
  if (verdict.decision === 'reject') {
    nextStep.status = 'rejected';
    nextStep.rejectReason = verdict.reason;
    return next;
  }
  const norm = normalizeStep(pipeline.steps[next.currentStepIdx]);
  if (norm.human_review) {
    nextStep.status = 'awaiting_review';
    return next;
  }
  return advance(next, pipeline);
}

export function approveStep(args: { state: RunState; pipeline: PipelineConfig }): RunState {
  const step = args.state.steps[args.state.currentStepIdx];
  if (!step || step.status !== 'awaiting_review') {
    throw new PipelineRunError(`Current step is not awaiting_review`);
  }
  return advance(clone(args.state), args.pipeline);
}

export function rejectStep(args: { state: RunState; reason?: string }): RunState {
  const step = args.state.steps[args.state.currentStepIdx];
  if (!step || (step.status !== 'awaiting_review' && step.status !== 'rejected')) {
    throw new PipelineRunError(`Current step cannot be rejected from status ${step?.status ?? 'unknown'}`);
  }
  const next = clone(args.state);
  next.steps[next.currentStepIdx].status = 'rejected';
  next.steps[next.currentStepIdx].rejectReason = args.reason ?? '';
  return next;
}

export function rerunStep(args: { state: RunState; feedback?: string }): RunState {
  const step = args.state.steps[args.state.currentStepIdx];
  if (!step || step.status !== 'rejected') {
    throw new PipelineRunError(`Current step is not rejected`);
  }
  const next = clone(args.state);
  next.steps[next.currentStepIdx] = {
    ...step,
    status: 'awaiting_work',
    revision: step.revision + 1,
    feedback: args.feedback ?? step.feedback,
    rejectReason: undefined,
    artifactsProduced: [],
    startedAt: new Date().toISOString(),
  };
  return next;
}

function advance(state: RunState, pipeline: PipelineConfig): RunState {
  const idx = state.currentStepIdx;
  state.steps[idx] = { ...state.steps[idx], status: 'approved', finishedAt: new Date().toISOString() };
  const nextIdx = nextRunnableStep(state.steps, idx);
  if (nextIdx < 0) {
    state.status = 'completed';
    return state;
  }
  state.currentStepIdx = nextIdx;
  state.steps[nextIdx] = { ...state.steps[nextIdx], status: 'awaiting_work', startedAt: new Date().toISOString() };
  state.status = 'running';
  void pipeline;
  return state;
}

function nextRunnableStep(steps: StepRecord[], afterIdx: number): number {
  return steps.findIndex((s, idx) => idx > afterIdx && s.status !== 'disabled' && s.status !== 'approved');
}

function missingPaths(root: string, templates: string[], context: Record<string, string>): string[] {
  return templates
    .map((p) => resolvePath(p, context))
    .filter((p) => !fs.existsSync(path.isAbsolute(p) ? p : path.join(root, p)));
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
