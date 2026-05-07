import { Command } from 'commander';
import chalk from 'chalk';
import { WorkspaceLoader, normalizeStep } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';

export function registerList(program: Command): void {
  program.command('list').description('List skills, agents, and pipelines').action((_opts, cmd) => {
    const ws = WorkspaceLoader.load(resolveWorkspaceRoot(cmd));
    console.log(chalk.bold('\nSkills'));
    ws.config.skills.forEach((s) => console.log(`  ${s.id} ${chalk.dim(s.path)}`));
    console.log(chalk.bold('\nAgents'));
    ws.config.agents.forEach((a) => console.log(`  ${a.id} ${chalk.dim(a.runner)} ${chalk.dim(a.skills.join(','))}`));
    console.log(chalk.bold('\nPipelines'));
    ws.config.pipelines.forEach((p) => console.log(`  ${p.id} ${chalk.dim(p.steps.map((s) => normalizeStep(s).agent).join(' -> '))}`));
    console.log();
  });
}
