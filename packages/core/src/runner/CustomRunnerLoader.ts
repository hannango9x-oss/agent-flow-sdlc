import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import type { AgentRunner } from './types';
import { RunnerValidationError } from './types';

export class CustomRunnerLoader {
  constructor(private readonly workspaceRoot: string) {}

  absolutePath(runnerPath: string): string {
    return path.isAbsolute(runnerPath) ? runnerPath : path.resolve(this.workspaceRoot, runnerPath);
  }

  async load(runnerPath: string): Promise<AgentRunner> {
    const abs = this.absolutePath(runnerPath);
    if (!fs.existsSync(abs)) { throw new RunnerValidationError('File does not exist', runnerPath); }

    const ext = path.extname(abs);
    let mod: unknown;
    if (ext === '.mjs') {
      const dynamicImport = new Function('u', 'return import(u)') as (url: string) => Promise<unknown>;
      mod = await dynamicImport(pathToFileURL(abs).href);
    } else if (ext === '.js' || ext === '.cjs') {
      delete require.cache[require.resolve(abs)];
      mod = require(abs);
    } else {
      throw new RunnerValidationError('Only .js, .cjs, and .mjs custom runners are supported', runnerPath);
    }

    return validateRunnerExport(mod, runnerPath);
  }
}

export function validateRunnerExport(mod: unknown, runnerPath: string): AgentRunner {
  if (typeof mod === 'function') { return { run: mod as AgentRunner['run'] }; }
  if (mod && typeof mod === 'object') {
    const obj = mod as Record<string, unknown>;
    if (typeof obj.run === 'function') { return { run: obj.run as AgentRunner['run'] }; }
    if (typeof obj.default === 'function') { return { run: obj.default as AgentRunner['run'] }; }
    if (obj.default && typeof obj.default === 'object' && typeof (obj.default as { run?: unknown }).run === 'function') {
      return { run: (obj.default as AgentRunner).run };
    }
  }
  throw new RunnerValidationError('Module must export a run(ctx) function', runnerPath);
}
