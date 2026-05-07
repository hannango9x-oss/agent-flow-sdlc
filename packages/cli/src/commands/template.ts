import { Command } from 'commander';
import chalk from 'chalk';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { PIPELINE_TEMPLATES } from '../templates';
import { applyPipelineTemplate } from '../services/templateService';

export function registerTemplate(program: Command): void {
  const cmd = program.command('template').description('Manage pipeline templates');

  cmd.command('list').action(() => {
    PIPELINE_TEMPLATES.forEach((template) => {
      console.log(`${template.id.padEnd(18)} ${chalk.dim(template.description)}`);
    });
  });

  cmd.command('apply <id>')
    .option('--force', 'replace existing template pipeline, agents, and skill files with backups')
    .action((id: string, opts: { force?: boolean }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      try {
        applyPipelineTemplate(root, id, { force: opts.force === true, overwriteSkillFiles: opts.force === true });
        console.log(chalk.green(`Applied template ${id}`));
      } catch (err) {
        console.error(chalk.red(err instanceof Error ? err.message : String(err)));
        process.exit(1);
      }
    });
}
