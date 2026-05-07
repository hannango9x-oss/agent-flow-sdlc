import * as fs from 'fs';
import * as path from 'path';
import { validateWorkspace, WORKSPACE_DIR } from '@agentflow/core';
import { getPipelineTemplate } from '../templates';
import { updateYaml } from '../yamlIO';
import { ensureObjectArray, upsertById } from './workspaceCollections';

export interface ApplyTemplateOptions {
  force?: boolean;
  replaceExistingItems?: boolean;
  overwriteSkillFiles?: boolean;
}

export function applyPipelineTemplate(
  root: string,
  id: string,
  opts: ApplyTemplateOptions = {},
): Record<string, unknown> {
  const template = getPipelineTemplate(id);
  if (!template) { throw new Error(`Template "${id}" not found.`); }

  return updateYaml(root, (doc) => {
    const skills = ensureObjectArray(doc, 'skills');
    const agents = ensureObjectArray(doc, 'agents');
    const pipelines = ensureObjectArray(doc, 'pipelines');
    if (!opts.force && pipelines.some((p) => p.id === template.pipeline.id)) {
      throw new Error(`Pipeline "${template.pipeline.id}" already exists. Use --force to replace.`);
    }

    const replace = opts.replaceExistingItems ?? true;
    for (const skill of template.skills) {
      writeTemplateSkill(root, skill.path, skill.content, opts.overwriteSkillFiles === true || opts.force === true);
      upsertById(skills, { id: skill.id, path: skill.path }, { replace });
    }
    for (const asset of template.assets ?? []) {
      writeTemplateAsset(root, asset.path, asset.content, opts.force === true);
    }
    for (const agent of template.agents) { upsertById(agents, agent, { replace }); }
    upsertById(pipelines, template.pipeline, { replace: true });
    validateWorkspace(doc, '.agentflow/workspace.yaml');
  });
}

function writeTemplateSkill(root: string, skillPath: string, content: string, overwrite: boolean): void {
  const full = path.isAbsolute(skillPath) ? skillPath : path.join(root, skillPath);
  const workspaceDir = path.join(root, WORKSPACE_DIR);
  if (!full.startsWith(workspaceDir + path.sep) && full !== workspaceDir) {
    throw new Error(`Template skill path must stay under ${WORKSPACE_DIR}: ${skillPath}`);
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  if (fs.existsSync(full) && !overwrite) { return; }
  if (fs.existsSync(full) && fs.readFileSync(full, 'utf8') !== content) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = path.join(root, WORKSPACE_DIR, 'backups', 'skills', stamp);
    fs.mkdirSync(path.dirname(path.join(backupDir, skillPath)), { recursive: true });
    fs.copyFileSync(full, path.join(backupDir, skillPath));
  }
  fs.writeFileSync(full, content, 'utf8');
}

function writeTemplateAsset(root: string, assetPath: string, content: string, overwrite: boolean): void {
  const full = path.isAbsolute(assetPath) ? assetPath : path.join(root, assetPath);
  const workspaceDir = path.join(root, WORKSPACE_DIR);
  if (!full.startsWith(workspaceDir + path.sep) && full !== workspaceDir) {
    throw new Error(`Template asset path must stay under ${WORKSPACE_DIR}: ${assetPath}`);
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  if (fs.existsSync(full) && !overwrite) { return; }
  if (fs.existsSync(full) && fs.readFileSync(full, 'utf8') !== content) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = path.join(root, WORKSPACE_DIR, 'backups', 'assets', stamp);
    fs.mkdirSync(path.dirname(path.join(backupDir, assetPath)), { recursive: true });
    fs.copyFileSync(full, path.join(backupDir, assetPath));
  }
  fs.writeFileSync(full, content, 'utf8');
}
