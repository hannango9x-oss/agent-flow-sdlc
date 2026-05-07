import * as fs from 'fs';
import * as path from 'path';
import { Command } from 'commander';
import chalk from 'chalk';
import { validateWorkspace, WORKSPACE_DIR } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { readYaml, updateYaml, writeYaml } from '../yamlIO';
import { PIPELINE_TEMPLATES } from '../templates';
import { applyPipelineTemplate } from '../services/templateService';
import { ensureObjectArray, upsertById } from '../services/workspaceCollections';

interface SavedPreset {
  id: string;
  savedAt: string;
  workspace: Record<string, unknown>;
}

export function registerPreset(program: Command): void {
  const cmd = program.command('preset').description('Apply, save, and list workspace presets');

  cmd.command('list').option('--json', 'raw JSON').action((opts: { json?: boolean }, actionCmd: Command) => {
    const root = resolveWorkspaceRoot(actionCmd);
    const saved = listSaved(root);
    const builtin = PIPELINE_TEMPLATES.map(({ id, description }) => ({ id, description }));
    if (opts.json) {
      console.log(JSON.stringify({ builtin, saved: saved.map(({ id, savedAt }) => ({ id, savedAt })) }, null, 2));
      return;
    }
    console.log(chalk.bold('\nBuilt-in templates'));
    builtin.forEach((p) => console.log(`  ${chalk.cyan(p.id.padEnd(18))} ${chalk.dim(p.description)}`));
    if (saved.length) {
      console.log(chalk.bold('\nSaved presets'));
      saved.forEach((p) => console.log(`  ${chalk.green(p.id.padEnd(18))} ${chalk.dim(p.savedAt)}`));
    }
    console.log();
  });

  cmd.command('save <id>').action((id: string, _opts, actionCmd: Command) => {
    const root = resolveWorkspaceRoot(actionCmd);
    const doc = readYaml(root);
    if (!doc) { throw new Error('No workspace.yaml found. Run agentflow init first.'); }
    validateWorkspace(doc, '.agentflow/workspace.yaml');
    const preset: SavedPreset = { id, savedAt: new Date().toISOString(), workspace: doc };
    fs.mkdirSync(presetDir(root), { recursive: true });
    fs.writeFileSync(path.join(presetDir(root), `${id}.json`), JSON.stringify(preset, null, 2) + '\n', 'utf8');
    console.log(chalk.green(`Saved preset ${id}`));
  });

  cmd.command('apply <id>')
    .option('--force', 'replace current workspace with saved preset, or replace built-in template items')
    .action((id: string, opts: { force?: boolean }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const saved = loadSaved(root, id);
      if (saved) {
        validateWorkspace(saved.workspace, `.agentflow/presets/${id}.json`);
        if (opts.force) {
          writeYaml(root, saved.workspace);
        } else {
          updateYaml(root, (doc) => mergeWorkspace(doc, saved.workspace));
        }
        console.log(chalk.green(`Applied saved preset ${id}`));
        return;
      }

      try {
        applyPipelineTemplate(root, id, {
          force: opts.force === true,
          replaceExistingItems: opts.force === true,
        });
        console.log(chalk.green(`Applied built-in preset ${id}`));
      } catch (err) {
        console.error(chalk.red((err instanceof Error ? err.message : String(err)).replace(/^Template/, 'Preset')));
        process.exit(1);
      }
    });
}

function presetDir(root: string): string {
  return path.join(root, WORKSPACE_DIR, 'presets');
}

function listSaved(root: string): SavedPreset[] {
  const dir = presetDir(root);
  if (!fs.existsSync(dir)) { return []; }
  return fs.readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => loadSaved(root, path.basename(file, '.json')))
    .filter((preset): preset is SavedPreset => !!preset);
}

function loadSaved(root: string, id: string): SavedPreset | null {
  const file = path.join(presetDir(root), `${id}.json`);
  if (!fs.existsSync(file)) { return null; }
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as SavedPreset; } catch { return null; }
}

function mergeWorkspace(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const key of ['skills', 'agents', 'pipelines', 'slash_commands']) {
    const to = ensureObjectArray(target, key);
    const from = Array.isArray(source[key]) ? source[key] as Array<Record<string, unknown>> : [];
    from.forEach((item) => upsertById(to, item, { replace: false }));
  }
  for (const key of ['environment', 'providers', 'model_routing']) {
    target[key] = { ...(target[key] as Record<string, unknown> | undefined), ...(source[key] as Record<string, unknown> | undefined) };
  }
  if (!target.state && source.state) { target.state = source.state; }
  if (!target.sidebar && source.sidebar) { target.sidebar = source.sidebar; }
  validateWorkspace(target, '.agentflow/workspace.yaml');
}
