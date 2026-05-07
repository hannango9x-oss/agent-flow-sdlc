import { Command } from 'commander';
import chalk from 'chalk';
import { WorkspaceLoader, startRun, RunStateStore, normalizeStep } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { parseContext, printRun, requirePipeline } from '../runHelpers';
import { createEpicState, listEpics, loadEpic, type EpicSummary, type EpicStatus } from '../epicsList';

export function registerEpic(program: Command): void {
  const cmd = program.command('epic').description('Manage epic entity state under docs/epics');

  cmd.command('start <id>')
    .description('Create docs/epics/<id>/state.json and optionally start a pipeline run')
    .requiredOption('--pipeline <pipelineId>', 'pipeline id')
    .option('--title <title>', 'epic title')
    .option('--description <text>', 'epic description')
    .option('--inputs <pairs>', 'input key=value pairs')
    .option('--run-id <runId>', 'run id; defaults to epic id')
    .option('--no-run', 'create epic state only')
    .action((id: string, opts: { pipeline: string; title?: string; description?: string; inputs?: string; runId?: string; run?: boolean }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      const pipeline = requirePipeline(root, opts.pipeline);
      const agents = pipeline.steps.map((step) => normalizeStep(step).agent);
      const inputs = parseContext(opts.inputs);
      const epic = createEpicState({
        workspaceRoot: root,
        config: ws.config,
        id,
        title: opts.title,
        description: opts.description,
        pipeline: opts.pipeline,
        agents,
        inputs,
      });
      printEpic(epic);

      if (opts.run !== false) {
        const runId = opts.runId ?? id;
        const state = startRun({ runId, pipeline, context: { ...inputs, epic: id } });
        RunStateStore.save(root, state);
        printRun(state);
      }
    });

  cmd.command('list')
    .option('--json', 'raw JSON')
    .option('--status <status>', 'filter by status')
    .action((opts: { json?: boolean; status?: string }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      let epics = listEpics(root, ws.config);
      if (opts.status) { epics = epics.filter((epic) => epic.status === opts.status); }
      if (opts.json) { console.log(JSON.stringify(epics, null, 2)); return; }
      if (!epics.length) {
        console.log(chalk.dim('No epics found.'));
        return;
      }
      for (const epic of epics) {
        const total = epic.stepDetails.length;
        const done = epic.stepDetails.filter((s) => s.status === 'done').length;
        console.log(`${chalk.bold(epic.id).padEnd(18)} ${color(epic.status)} ${done}/${total} ${chalk.dim(epic.pipeline ?? '')} ${epic.title}`);
      }
    });

  cmd.command('status <id>')
    .alias('show')
    .option('--json', 'raw JSON')
    .action((id: string, opts: { json?: boolean }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      const epic = loadEpic(root, ws.config, id);
      if (!epic) {
        console.error(chalk.red(`Epic "${id}" not found.`));
        process.exit(1);
      }
      if (opts.json) { console.log(JSON.stringify(epic, null, 2)); return; }
      printEpic(epic);
    });
}

function printEpic(epic: EpicSummary): void {
  console.log(`\n${chalk.bold(epic.id)} ${color(epic.status)}`);
  if (epic.title) { console.log(chalk.dim('title:    ') + epic.title); }
  if (epic.description) { console.log(chalk.dim('desc:     ') + epic.description); }
  if (epic.pipeline) { console.log(chalk.dim('pipeline: ') + epic.pipeline); }
  console.log(chalk.dim('state:    ') + epic.statePath);
  for (const [idx, step] of epic.stepDetails.entries()) {
    const marker = idx === epic.currentStep && epic.status === 'in_progress' ? '>' : ' ';
    console.log(` ${marker} ${String(idx).padStart(2)} ${step.agent.padEnd(20)} ${color(step.status)}`);
  }
}

function color(status: EpicStatus): string {
  if (status === 'done') { return chalk.green(status); }
  if (status === 'failed') { return chalk.red(status); }
  if (status === 'in_progress') { return chalk.yellow(status); }
  return chalk.dim(status);
}
