import { RunStateStore, WorkspaceLoader, type RunState } from '@agentflow/core';
import { syncEpicFromRun } from '../epicsList';

export function saveRunAndSyncEpic(root: string, state: RunState): void {
  RunStateStore.save(root, state);
  syncRunEpic(root, state);
}

export function syncRunEpic(root: string, state: RunState): void {
  try {
    syncEpicFromRun(root, WorkspaceLoader.load(root).config, state);
  } catch {
    // Epic state is a compatibility projection; run persistence must remain authoritative.
  }
}
