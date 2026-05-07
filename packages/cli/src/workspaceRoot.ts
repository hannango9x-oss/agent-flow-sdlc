import * as path from 'path';
import type { Command } from 'commander';

export function resolveWorkspaceRoot(cmd: Command): string {
  const opts = cmd.optsWithGlobals() as { workspace?: string };
  return path.resolve(opts.workspace ?? process.cwd());
}
