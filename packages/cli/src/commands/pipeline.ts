import { Command } from 'commander';
import chalk from 'chalk';
import { validateWorkspace } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { asArray, existingIds, requireYaml, updateYaml } from '../yamlIO';

export function registerPipeline(program: Command): void {
  const cmd = program.command('pipeline').description('Manage pipelines');

  cmd.command('add')
    .requiredOption('--id <id>', 'pipeline id')
    .requiredOption('--steps <agents>', 'comma-separated agent ids')
    .option('--human-review', 'make every step require human review')
    .action((opts: { id: string; steps: string; humanReview?: boolean }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      updateYaml(root, (doc) => {
      const pipelines = asArray(doc, 'pipelines');
      if (existingIds(pipelines).has(opts.id)) {
        console.error(chalk.red(`Pipeline "${opts.id}" already exists.`));
        process.exit(1);
      }
      const stepIds = opts.steps.split(',').map((s) => s.trim()).filter(Boolean);
      const agents = existingIds(asArray(doc, 'agents'));
      const missing = stepIds.filter((id) => !agents.has(id));
      if (missing.length) {
        console.error(chalk.red(`Unknown agents: ${missing.join(', ')}`));
        process.exit(1);
      }
      pipelines.push({
        id: opts.id,
        steps: stepIds.map((agent) => opts.humanReview ? { agent, human_review: true } : agent),
        on_failure: 'stop',
      });
      validateWorkspace(doc, '.agentflow/workspace.yaml');
      });
      console.log(chalk.green(`Added pipeline ${opts.id}`));
    });

  cmd.command('list').option('--json', 'raw JSON').action((opts: { json?: boolean }, actionCmd: Command) => {
    const pipelines = asArray(requireYaml(resolveWorkspaceRoot(actionCmd)), 'pipelines');
    if (opts.json) { console.log(JSON.stringify(pipelines, null, 2)); return; }
    pipelines.forEach((p) => {
      const steps = Array.isArray(p.steps)
        ? p.steps.map((s) => typeof s === 'string' ? s : String((s as Record<string, unknown>).agent ?? '?')).join(' -> ')
        : '';
      console.log(`${String(p.id).padEnd(20)} ${chalk.dim(steps)}`);
    });
  });

  cmd.command('show <id>').action((id: string, _opts, actionCmd: Command) => {
    const pipeline = asArray(requireYaml(resolveWorkspaceRoot(actionCmd)), 'pipelines').find((p) => p.id === id);
    if (!pipeline) {
      console.error(chalk.red(`Pipeline "${id}" not found.`));
      process.exit(1);
    }
    console.log(JSON.stringify(pipeline, null, 2));
  });

  cmd.command('remove <id>').action((id: string, _opts, actionCmd: Command) => {
    const root = resolveWorkspaceRoot(actionCmd);
    updateYaml(root, (doc) => {
      doc.pipelines = asArray(doc, 'pipelines').filter((p) => p.id !== id);
    });
    console.log(chalk.green(`Removed pipeline ${id}`));
  });
}
