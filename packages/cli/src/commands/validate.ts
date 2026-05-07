import { Command } from 'commander';
import chalk from 'chalk';
import { WorkspaceLoader } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';

export function registerValidate(program: Command): void {
  program.command('validate').description('Validate .agentflow/workspace.yaml').action((_opts, cmd) => {
    const root = resolveWorkspaceRoot(cmd);
    try {
      const ws = WorkspaceLoader.load(root);
      console.log(chalk.green('valid'));
      console.log(chalk.dim(`${ws.config.agents.length} agents, ${ws.config.skills.length} skills, ${ws.config.pipelines.length} pipelines`));
    } catch (err) {
      console.error(chalk.red(err instanceof Error ? err.message : String(err)));
      process.exit(1);
    }
  });
}
