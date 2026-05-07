import { Command } from 'commander';
import chalk from 'chalk';
import { validateWorkspace } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { asArray, requireYaml, updateYaml } from '../yamlIO';

const CURRENT_WORKSPACE_VERSION = '1.0';

export function registerMigrate(program: Command): void {
  program
    .command('migrate')
    .description('Normalize workspace.yaml to the current schema and write a backup')
    .option('--dry-run', 'print migrated YAML JSON without writing')
    .action((opts: { dryRun?: boolean }, cmd: Command) => {
      const root = resolveWorkspaceRoot(cmd);
      const doc = requireYaml(root);
      const migrated = migrateWorkspaceDoc(doc);
      validateWorkspace(migrated, '.agentflow/workspace.yaml');

      if (opts.dryRun) {
        console.log(JSON.stringify(migrated, null, 2));
        return;
      }

      updateYaml(root, (current) => {
        const next = migrateWorkspaceDoc(current);
        validateWorkspace(next, '.agentflow/workspace.yaml');
        return next;
      });
      console.log(chalk.green(`Migrated workspace.yaml to version ${CURRENT_WORKSPACE_VERSION}`));
      console.log(chalk.dim('A backup was written under .agentflow/backups/ when an existing workspace.yaml was present.'));
    });
}

export function migrateWorkspaceDoc(input: Record<string, unknown>): Record<string, unknown> {
  const doc: Record<string, unknown> = { ...input };
  doc.version = typeof doc.version === 'string' && doc.version.trim() ? doc.version : CURRENT_WORKSPACE_VERSION;
  doc.name = typeof doc.name === 'string' && doc.name.trim() ? doc.name : 'AgentFlow Workspace';
  doc.environment = doc.environment && typeof doc.environment === 'object' && !Array.isArray(doc.environment)
    ? doc.environment
    : {};

  const skills = asArray(doc, 'skills');
  for (const skill of skills) {
    if (typeof skill.path !== 'string' && typeof skill.id === 'string') {
      skill.path = `./.agentflow/skills/${skill.id}.md`;
    }
  }

  const agents = asArray(doc, 'agents');
  for (const agent of agents) {
    if (!Array.isArray(agent.skills) && typeof agent.skill === 'string') {
      agent.skills = [agent.skill];
      delete agent.skill;
    }
    if (typeof agent.runner !== 'string') {
      agent.runner = 'openai';
    }
    if (!agent.env || typeof agent.env !== 'object' || Array.isArray(agent.env)) {
      agent.env = {};
    }
  }

  const pipelines = asArray(doc, 'pipelines');
  for (const pipeline of pipelines) {
    if (typeof pipeline.on_failure !== 'string') {
      pipeline.on_failure = 'stop';
    }
  }

  return doc;
}
