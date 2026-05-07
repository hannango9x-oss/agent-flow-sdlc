import { Command } from 'commander';
import chalk from 'chalk';
import { RunStateStore } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { colorStatus } from '../runHelpers';

export function registerWatch(program: Command): void {
  program
    .command('watch')
    .description('Render a live run summary')
    .option('--interval <ms>', 'poll interval in milliseconds', '1000')
    .action((opts: { interval: string }, cmd: Command) => {
      const root = resolveWorkspaceRoot(cmd);
      const interval = Math.max(250, Number(opts.interval) || 1000);

      const render = () => {
        process.stdout.write('\x1Bc');
        const runs = RunStateStore.list(root);
        console.log(chalk.bold('AgentFlow runs'));
        console.log(chalk.dim(root));
        console.log();
        if (runs.length === 0) {
          console.log(chalk.dim('No runs yet.'));
          return;
        }
        for (const run of runs) {
          const step = run.steps[run.currentStepIdx];
          const current = step ? `${step.stepIdx}:${step.agent} ${step.status}` : 'none';
          console.log(`${chalk.bold(run.runId.padEnd(24))} ${run.pipelineId.padEnd(18)} ${colorStatus(run.status).padEnd(20)} ${chalk.dim(current)}`);
        }
      };

      render();
      const timer = setInterval(render, interval);
      process.on('SIGINT', () => {
        clearInterval(timer);
        process.stdout.write('\n');
        process.exit(0);
      });
    });
}
