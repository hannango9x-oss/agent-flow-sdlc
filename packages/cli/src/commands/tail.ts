import { Command } from 'commander';
import chalk from 'chalk';
import { RunStateStore } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { colorStatus } from '../runHelpers';

export function registerTail(program: Command): void {
  program
    .command('tail [runId]')
    .description('Stream run state changes')
    .option('--interval <ms>', 'poll interval in milliseconds', '1000')
    .action((runId: string | undefined, opts: { interval: string }, cmd: Command) => {
      const root = resolveWorkspaceRoot(cmd);
      const dir = RunStateStore.dir(root);
      const interval = Math.max(250, Number(opts.interval) || 1000);

      const seen = new Map<string, string>();
      const printChanges = () => {
        const runs = RunStateStore.list(root).filter((r) => !runId || r.runId === runId);
        for (const run of runs) {
          const step = run.steps[run.currentStepIdx];
          const sig = `${run.status}:${run.currentStepIdx}:${step?.status}:${step?.revision}:${run.updatedAt}`;
          if (seen.get(run.runId) === sig) { continue; }
          seen.set(run.runId, sig);
          const current = step ? `${step.stepIdx}:${step.agent} ${step.status}` : 'none';
          console.log(`${new Date().toISOString()} ${chalk.bold(run.runId)} ${colorStatus(run.status)} ${chalk.dim(current)}`);
        }
      };

      printChanges();
      console.log(chalk.dim(`Polling ${dir}. Press Ctrl+C to stop.`));
      const timer = setInterval(printChanges, interval);
      process.on('SIGINT', () => {
        clearInterval(timer);
        process.stdout.write('\n');
        process.exit(0);
      });
    });
}
