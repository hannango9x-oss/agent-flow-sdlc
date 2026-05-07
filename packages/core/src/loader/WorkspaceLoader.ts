import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { validateWorkspace, type WorkspaceConfig } from '../schema/WorkspaceSchema';
import { EnvResolver } from './EnvResolver';
import { SkillLoader } from './SkillLoader';
import { RunnerRegistry } from '../runner/RunnerRegistry';

export const WORKSPACE_DIR = '.agentflow';
export const WORKSPACE_FILENAME = 'workspace.yaml';

export class WorkspaceNotFoundError extends Error {
  constructor(root: string) {
    super(`No ${WORKSPACE_DIR}/${WORKSPACE_FILENAME} found under ${root}`);
    this.name = 'WorkspaceNotFoundError';
  }
}

export class WorkspaceParseError extends Error {
  constructor(message: string, public readonly path: string) {
    super(`[workspace ${path}] ${message}`);
    this.name = 'WorkspaceParseError';
  }
}

export interface LoadedWorkspace {
  root: string;
  configPath: string;
  config: WorkspaceConfig;
  envResolver: EnvResolver;
  skills: SkillLoader;
  runners: RunnerRegistry;
}

export class WorkspaceLoader {
  static configPath(root: string): string {
    return path.join(root, WORKSPACE_DIR, WORKSPACE_FILENAME);
  }

  static load(root: string): LoadedWorkspace {
    const configPath = WorkspaceLoader.configPath(root);
    if (!fs.existsSync(configPath)) { throw new WorkspaceNotFoundError(root); }

    let parsed: unknown;
    try {
      parsed = yaml.load(fs.readFileSync(configPath, 'utf8'));
    } catch (err) {
      throw new WorkspaceParseError(err instanceof Error ? err.message : String(err), configPath);
    }

    if (!parsed) { throw new WorkspaceParseError('workspace.yaml is empty', configPath); }
    const config = validateWorkspace(parsed, configPath);

    return {
      root,
      configPath,
      config,
      envResolver: new EnvResolver(),
      skills: new SkillLoader(root, config.skills),
      runners: new RunnerRegistry(root, config),
    };
  }
}
