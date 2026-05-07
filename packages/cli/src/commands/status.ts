import { Command } from 'commander';
import chalk from 'chalk';
import { RunStateStore } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { colorStatus, printRun } from '../runHelpers';

export function registerStatus(program: Command): void {
  program
    .command('status [runId]')
    .description('Show run status, or list recent runs')
    .option('--json', 'print raw JSON')
    .action((runId: string | undefined, opts: { json?: boolean }, cmd: Command) => {
      const root = resolveWorkspaceRoot(cmd);
      if (runId) {
        const state = RunStateStore.load(root, runId);
        if (!state) {
          console.error(chalk.red(`Run "${runId}" not found.`));
          process.exit(1);
        }
        if (opts.json) {
          console.log(JSON.stringify(state, null, 2));
        } else {
          printRun(state);
        }
        return;
      }

      const runs = RunStateStore.list(root);
      if (opts.json) {
        console.log(JSON.stringify(runs, null, 2));
        return;
      }
      if (runs.length === 0) {
        console.log(chalk.dim('No runs yet. Start one with: agentflow run start <pipelineId>'));
        return;
      }
      for (const run of runs) {
        const step = run.steps[run.currentStepIdx];
        const current = step ? `${step.stepIdx}:${step.agent} ${step.status}` : 'none';
        console.log(`${chalk.bold(run.runId)} ${chalk.dim(run.pipelineId)} ${colorStatus(run.status)} ${chalk.dim(current)}`);
      }
    });
}
