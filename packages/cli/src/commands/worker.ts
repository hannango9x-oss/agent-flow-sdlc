import { Command } from 'commander';
import chalk from 'chalk';
import { RunStateStore } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { execRunOnceLocked, buildExecOptions, type ExecOptionsRaw } from './run';

export function registerWorker(program: Command): void {
  program
    .command('worker')
    .description('Poll for runnable runs and execute one step at a time')
    .option('--interval <ms>', 'poll interval in milliseconds', '2000')
    .option('--once', 'process one polling cycle and exit')
    .option('--auto-approve', 'auto approve human review gates')
    .option('--retries <count>', 'retry failed runner attempts', '0')
    .option('--timeout <ms>', 'timeout per runner attempt in milliseconds')
    .action(async (opts: ExecOptionsRaw & { interval: string; once?: boolean }, cmd: Command) => {
      const root = resolveWorkspaceRoot(cmd);
      const interval = Math.max(250, Number(opts.interval) || 2000);

      const tick = async () => {
        const runs = RunStateStore.list(root).filter((run) => {
          if (run.status !== 'running') { return false; }
          const step = run.steps[run.currentStepIdx];
          return !!step && ['awaiting_work', 'awaiting_auto_review', 'awaiting_review'].includes(step.status);
        });

        for (const run of runs) {
          const locked = await RunStateStore.tryRunLockAsync(root, run.runId, async () => {
            console.log(chalk.dim(`[worker] processing ${run.runId}`));
            return execRunOnceLocked(root, run.runId, buildExecOptions(root, run.runId, opts));
          });
          if (locked) { return true; }
        }
        return false;
      };

      if (opts.once) {
        await tick();
        return;
      }

      console.log(chalk.green(`AgentFlow worker polling ${root} every ${interval}ms`));
      const timer = setInterval(() => { void tick(); }, interval);
      await tick();
      process.on('SIGINT', () => {
        clearInterval(timer);
        process.stdout.write('\n');
        process.exit(0);
      });
    });
}
