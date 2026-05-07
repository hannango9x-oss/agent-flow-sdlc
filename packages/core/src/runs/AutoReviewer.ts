import * as path from 'path';
import { pathToFileURL } from 'url';
import type { PipelineConfig } from '../schema/WorkspaceSchema';
import { normalizeStep } from '../schema/WorkspaceSchema';
import type { AutoReviewVerdict, RunState } from './RunState';

export interface AutoReviewContext {
  workspaceRoot: string;
  state: RunState;
  pipeline: PipelineConfig;
  stepIdx: number;
  artifacts: string[];
}

export async function runAutoReview(args: {
  workspaceRoot: string;
  state: RunState;
  pipeline: PipelineConfig;
}): Promise<AutoReviewVerdict> {
  const idx = args.state.currentStepIdx;
  const norm = normalizeStep(args.pipeline.steps[idx]);
  if (!norm.auto_review_runner) { throw new Error(`Step "${norm.agent}" has no auto_review_runner`); }

  const runnerPath = path.isAbsolute(norm.auto_review_runner)
    ? norm.auto_review_runner
    : path.join(args.workspaceRoot, norm.auto_review_runner);
  const dynamicImport = new Function('u', 'return import(u)') as (url: string) => Promise<unknown>;
  const mod = await dynamicImport(pathToFileURL(runnerPath).href) as { default?: unknown };
  const fn = typeof mod.default === 'function' ? mod.default : mod;
  if (typeof fn !== 'function') { throw new Error(`Auto-review runner must export a function`); }

  const raw = await Promise.resolve(fn({
    workspaceRoot: args.workspaceRoot,
    state: args.state,
    pipeline: args.pipeline,
    stepIdx: idx,
    artifacts: args.state.steps[idx].artifactsProduced,
  } satisfies AutoReviewContext));

  const at = new Date().toISOString();
  if (!raw || (raw.decision !== 'pass' && raw.decision !== 'reject')) {
    return { decision: 'reject', reason: 'Auto-review returned malformed verdict', at, runner: runnerPath };
  }
  return { decision: raw.decision, reason: String(raw.reason ?? ''), at, runner: runnerPath };
}
