import { Command } from 'commander';
import chalk from 'chalk';
import { type StepStatus } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import {
  colorStatus,
  printRun,
  requireRun,
  requireStepIdx,
  VALID_STEP_STATUSES,
} from '../runHelpers';
import { saveRunAndSyncEpic } from '../services/runPersistence';

export function registerStep(program: Command): void {
  const cmd = program
    .command('step')
    .description('Manually control a step in a run');

  cmd.command('start <runId> <step>')
    .description('Set a step to awaiting_work and move the pointer to it')
    .action((runId: string, step: string, _opts, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const state = requireRun(root, runId);
      const idx = requireStepIdx(state, step);
      const prev = state.currentStepIdx;
      if (prev !== idx && state.steps[prev]?.status === 'awaiting_work') {
        state.steps[prev] = { ...state.steps[prev], status: 'pending', startedAt: undefined };
      }
      state.steps[idx] = {
        ...state.steps[idx],
        status: 'awaiting_work',
        startedAt: new Date().toISOString(),
        rejectReason: undefined,
        artifactsProduced: [],
      };
      state.currentStepIdx = idx;
      state.status = 'running';
      saveRunAndSyncEpic(root, state);
      printRun(state);
    });

  cmd.command('done <runId> <step>')
    .description('Mark a step approved without artifact validation')
    .option('--reason <text>', 'note stored as feedback')
    .action((runId: string, step: string, opts: { reason?: string }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const state = requireRun(root, runId);
      const idx = requireStepIdx(state, step);
      state.steps[idx] = {
        ...state.steps[idx],
        status: 'approved',
        finishedAt: new Date().toISOString(),
        feedback: opts.reason ?? state.steps[idx].feedback,
      };
      advancePointerAfterManualChange(state, idx);
      saveRunAndSyncEpic(root, state);
      printRun(state);
    });

  cmd.command('skip <runId> <step>')
    .description('Mark a step approved with skip feedback')
    .action((runId: string, step: string, _opts, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const state = requireRun(root, runId);
      const idx = requireStepIdx(state, step);
      state.steps[idx] = {
        ...state.steps[idx],
        status: 'approved',
        finishedAt: new Date().toISOString(),
        feedback: 'Skipped manually.',
      };
      advancePointerAfterManualChange(state, idx);
      saveRunAndSyncEpic(root, state);
      printRun(state);
    });

  cmd.command('reset <runId> <step>')
    .description('Reset a step to pending')
    .action((runId: string, step: string, _opts, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const state = requireRun(root, runId);
      const idx = requireStepIdx(state, step);
      state.steps[idx] = {
        ...state.steps[idx],
        status: 'pending',
        startedAt: undefined,
        finishedAt: undefined,
        feedback: undefined,
        rejectReason: undefined,
        autoReviewVerdict: undefined,
        artifactsProduced: [],
      };
      if (state.status === 'completed') { state.status = 'running'; }
      saveRunAndSyncEpic(root, state);
      printRun(state);
    });

  cmd.command('set <runId> <step> <status>')
    .description(`Set raw step status: ${VALID_STEP_STATUSES.join(', ')}`)
    .action((runId: string, step: string, status: string, _opts, actionCmd: Command) => {
      if (!VALID_STEP_STATUSES.includes(status as StepStatus)) {
        console.error(chalk.red(`Invalid status "${status}".`));
        console.error(chalk.dim(`Valid: ${VALID_STEP_STATUSES.join(', ')}`));
        process.exit(1);
      }
      const root = resolveWorkspaceRoot(actionCmd);
      const state = requireRun(root, runId);
      const idx = requireStepIdx(state, step);
      state.steps[idx] = { ...state.steps[idx], status: status as StepStatus };
      if (status === 'awaiting_work' || status === 'awaiting_review' || status === 'awaiting_auto_review' || status === 'rejected') {
        state.currentStepIdx = idx;
        state.status = 'running';
      }
      if (state.steps.every((s) => s.status === 'approved' || s.status === 'disabled')) {
        state.status = 'completed';
      }
      saveRunAndSyncEpic(root, state);
      console.log(`Step ${idx} -> ${colorStatus(status)}`);
      printRun(state);
    });

  cmd.command('jump <runId> <step>')
    .description('Approve earlier pending steps and start the chosen step')
    .action((runId: string, step: string, _opts, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const state = requireRun(root, runId);
      const idx = requireStepIdx(state, step);
      const now = new Date().toISOString();
      for (let i = 0; i < idx; i++) {
        if (state.steps[i].status === 'pending') {
          state.steps[i] = { ...state.steps[i], status: 'approved', finishedAt: now, feedback: 'Approved by step jump.' };
        }
      }
      state.steps[idx] = {
        ...state.steps[idx],
        status: 'awaiting_work',
        startedAt: now,
        rejectReason: undefined,
        artifactsProduced: [],
      };
      state.currentStepIdx = idx;
      state.status = 'running';
      saveRunAndSyncEpic(root, state);
      printRun(state);
    });
}

function advancePointerAfterManualChange(state: ReturnType<typeof requireRun>, changedIdx: number): void {
  if (state.steps.every((s) => s.status === 'approved' || s.status === 'disabled')) {
    state.status = 'completed';
    return;
  }
  if (state.currentStepIdx === changedIdx) {
    const next = state.steps.find((s, idx) => idx > changedIdx && s.status !== 'approved' && s.status !== 'disabled');
    if (next) {
      state.currentStepIdx = next.stepIdx;
      if (next.status === 'pending') {
        next.status = 'awaiting_work';
        next.startedAt = new Date().toISOString();
      }
    }
  }
  state.status = 'running';
}
