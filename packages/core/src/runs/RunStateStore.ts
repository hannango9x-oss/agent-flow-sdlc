import * as fs from 'fs';
import * as path from 'path';
import type { RunState } from './RunState';

const RUNS_DIR = path.join('.agentflow', 'runs');
export const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export class RunStateStore {
  static dir(root: string): string {
    return path.join(root, RUNS_DIR);
  }

  static file(root: string, runId: string): string {
    if (!RUN_ID_PATTERN.test(runId)) { throw new Error(`Invalid run id: ${runId}`); }
    return path.join(RunStateStore.dir(root), `${runId}.json`);
  }

  static list(root: string): RunState[] {
    const dir = RunStateStore.dir(root);
    if (!fs.existsSync(dir)) { return []; }
    return fs.readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as RunState; }
        catch { return null; }
      })
      .filter((r): r is RunState => !!r && r.schemaVersion === 1)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  static load(root: string, runId: string): RunState | null {
    const file = RunStateStore.file(root, runId);
    if (!fs.existsSync(file)) { return null; }
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return parsed?.schemaVersion === 1 ? parsed as RunState : null;
    } catch {
      return null;
    }
  }

  static save(root: string, state: RunState): void {
    const dir = RunStateStore.dir(root);
    fs.mkdirSync(dir, { recursive: true });
    state.updatedAt = new Date().toISOString();
    const file = RunStateStore.file(root, state.runId);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
  }

  static delete(root: string, runId: string): void {
    const file = RunStateStore.file(root, runId);
    if (fs.existsSync(file)) { fs.unlinkSync(file); }
  }

  static lockFile(root: string, runId: string): string {
    if (!RUN_ID_PATTERN.test(runId)) { throw new Error(`Invalid run id: ${runId}`); }
    return path.join(root, '.agentflow', 'locks', `${runId}.lock`);
  }

  static withRunLock<T>(root: string, runId: string, fn: () => T): T {
    const lockPath = RunStateStore.lockFile(root, runId);
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
    const fd = acquireLock(lockPath, 1000);
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, runId, at: new Date().toISOString() }));
      return fn();
    } finally {
      fs.closeSync(fd);
      try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
    }
  }

  static async withRunLockAsync<T>(root: string, runId: string, fn: () => Promise<T>): Promise<T> {
    const lockPath = RunStateStore.lockFile(root, runId);
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
    const fd = acquireLock(lockPath, 1000);
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, runId, at: new Date().toISOString() }));
      return await fn();
    } finally {
      fs.closeSync(fd);
      try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
    }
  }

  static tryRunLock<T>(root: string, runId: string, fn: () => T): T | null {
    const lockPath = RunStateStore.lockFile(root, runId);
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
    let fd: number;
    try {
      fd = fs.openSync(lockPath, 'wx');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST' && isStaleLock(lockPath)) {
        try { fs.unlinkSync(lockPath); } catch { return null; }
        try { fd = fs.openSync(lockPath, 'wx'); } catch { return null; }
      } else {
        return null;
      }
    }
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, runId, at: new Date().toISOString() }));
      return fn();
    } finally {
      fs.closeSync(fd);
      try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
    }
  }

  static async tryRunLockAsync<T>(root: string, runId: string, fn: () => Promise<T>): Promise<T | null> {
    const lockPath = RunStateStore.lockFile(root, runId);
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
    let fd: number;
    try {
      fd = fs.openSync(lockPath, 'wx');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST' && isStaleLock(lockPath)) {
        try { fs.unlinkSync(lockPath); } catch { return null; }
        try { fd = fs.openSync(lockPath, 'wx'); } catch { return null; }
      } else {
        return null;
      }
    }
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, runId, at: new Date().toISOString() }));
      return await fn();
    } finally {
      fs.closeSync(fd);
      try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
    }
  }
}

function acquireLock(lockPath: string, timeoutMs: number): number {
  const started = Date.now();
  while (true) {
    try {
      return fs.openSync(lockPath, 'wx');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') { throw err; }
      if (isStaleLock(lockPath)) {
        try { fs.unlinkSync(lockPath); continue; } catch { /* ignore */ }
      }
      if (Date.now() - started > timeoutMs) {
        throw new Error(`Run is locked by another process: ${lockPath}`);
      }
      sleep(100);
    }
  }
}

function isStaleLock(lockPath: string): boolean {
  try {
    return Date.now() - fs.statSync(lockPath).mtimeMs > 60000;
  } catch {
    return false;
  }
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
