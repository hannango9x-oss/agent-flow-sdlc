import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { WORKSPACE_DIR, WORKSPACE_FILENAME } from '@agentflow/core';

export function workspaceYamlPath(root: string): string {
  return path.join(root, WORKSPACE_DIR, WORKSPACE_FILENAME);
}

export function workspaceBackupDir(root: string): string {
  return path.join(root, WORKSPACE_DIR, 'backups');
}

export function readYaml(root: string): Record<string, unknown> | null {
  const file = workspaceYamlPath(root);
  if (!fs.existsSync(file)) { return null; }
  const parsed = yaml.load(fs.readFileSync(file, 'utf8'));
  if (!parsed || typeof parsed !== 'object') { throw new Error(`Invalid YAML object at ${file}`); }
  return parsed as Record<string, unknown>;
}

export function writeYaml(root: string, doc: Record<string, unknown>): void {
  withWorkspaceLock(root, () => writeYamlUnlocked(root, doc));
}

export function updateYaml(root: string, updater: (doc: Record<string, unknown>) => Record<string, unknown> | void): Record<string, unknown> {
  return withWorkspaceLock(root, () => {
    const doc = requireYaml(root);
    const updated = updater(doc) ?? doc;
    writeYamlUnlocked(root, updated);
    return updated;
  });
}

export function writeYamlUnlocked(root: string, doc: Record<string, unknown>): void {
  const file = workspaceYamlPath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  backupWorkspaceYaml(root);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, yaml.dump(doc, { lineWidth: 120, noRefs: true }), 'utf8');
  fs.renameSync(tmp, file);
}

export function backupWorkspaceYaml(root: string): string | null {
  const file = workspaceYamlPath(root);
  if (!fs.existsSync(file)) { return null; }
  const dir = workspaceBackupDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(dir, `workspace-${stamp}.yaml`);
  fs.copyFileSync(file, backup);
  pruneBackups(dir, 20);
  return backup;
}

export function withWorkspaceLock<T>(root: string, fn: () => T): T {
  const lockPath = path.join(root, WORKSPACE_DIR, 'workspace.lock');
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const started = Date.now();
  while (true) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      try {
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
        return fn();
      } finally {
        fs.closeSync(fd);
        try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') { throw err; }
      if (isStaleLock(lockPath)) {
        try { fs.unlinkSync(lockPath); continue; } catch { /* another process won */ }
      }
      if (Date.now() - started > 10000) {
        throw new Error(`Timed out waiting for workspace lock: ${lockPath}`);
      }
      sleep(100);
    }
  }
}

export function requireYaml(root: string): Record<string, unknown> {
  const doc = readYaml(root);
  if (!doc) {
    throw new Error(`No ${WORKSPACE_DIR}/${WORKSPACE_FILENAME} found. Run: agentflow init`);
  }
  return doc;
}

export function asArray(doc: Record<string, unknown>, key: string): Array<Record<string, unknown>> {
  const value = doc[key];
  if (Array.isArray(value)) { return value as Array<Record<string, unknown>>; }
  const fresh: Array<Record<string, unknown>> = [];
  doc[key] = fresh;
  return fresh;
}

export function existingIds(items: Array<Record<string, unknown>>): Set<string> {
  return new Set(items.map((item) => item.id).filter((id): id is string => typeof id === 'string'));
}

function pruneBackups(dir: string, keep: number): void {
  const files = fs.readdirSync(dir)
    .filter((f) => f.startsWith('workspace-') && f.endsWith('.yaml'))
    .sort()
    .reverse();
  for (const file of files.slice(keep)) {
    try { fs.unlinkSync(path.join(dir, file)); } catch { /* ignore */ }
  }
}

function isStaleLock(lockPath: string): boolean {
  try {
    const ageMs = Date.now() - fs.statSync(lockPath).mtimeMs;
    return ageMs > 30000;
  } catch {
    return false;
  }
}

function sleep(ms: number): void {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // Synchronous CLI lock wait; short and avoids extra runtime dependencies.
  }
}
