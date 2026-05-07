import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  approveStep,
  markStepDone,
  rerunStep,
  startRun,
  submitAutoReviewVerdict,
  type PipelineConfig,
} from '../src';

function root(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agentflow-'));
}

function touch(base: string, rel: string): void {
  const abs = path.join(base, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, 'ok');
}

describe('Pipeline run state', () => {
  it('starts at the first enabled step and skips disabled steps', () => {
    const pipeline: PipelineConfig = {
      id: 'p',
      on_failure: 'stop',
      steps: [
        { agent: 'a', enabled: false, requires: [], produces: [], auto_review: false, human_review: false },
        'b',
      ],
    };
    const state = startRun({ runId: 'R-1', pipeline, context: {} });
    expect(state.currentStepIdx).toBe(1);
    expect(state.steps[0].status).toBe('disabled');
    expect(state.steps[1].status).toBe('awaiting_work');
  });

  it('validates produces, waits for review, then completes', () => {
    const base = root();
    const pipeline: PipelineConfig = {
      id: 'p',
      on_failure: 'stop',
      steps: [{ agent: 'qa', requires: [], produces: ['out.md'], auto_review: false, human_review: true, enabled: true }],
    };
    let state = startRun({ runId: 'R-2', pipeline, context: {} });
    touch(base, 'out.md');
    state = markStepDone({ state, pipeline, workspaceRoot: base });
    expect(state.steps[0].status).toBe('awaiting_review');
    state = approveStep({ state, pipeline });
    expect(state.status).toBe('completed');
  });

  it('supports auto-review reject and rerun', () => {
    const base = root();
    const pipeline: PipelineConfig = {
      id: 'p',
      on_failure: 'stop',
      steps: [{
        agent: 'qa',
        requires: [],
        produces: ['out.md'],
        auto_review: true,
        auto_review_runner: 'validator.mjs',
        human_review: false,
        enabled: true,
      }],
    };
    let state = startRun({ runId: 'R-3', pipeline, context: {} });
    touch(base, 'out.md');
    state = markStepDone({ state, pipeline, workspaceRoot: base });
    state = submitAutoReviewVerdict({
      state,
      pipeline,
      verdict: { decision: 'reject', reason: 'bad', at: 'now', runner: 'validator' },
    });
    expect(state.steps[0].status).toBe('rejected');
    state = rerunStep({ state, feedback: 'fix it' });
    expect(state.steps[0].status).toBe('awaiting_work');
    expect(state.steps[0].revision).toBe(2);
  });
});
