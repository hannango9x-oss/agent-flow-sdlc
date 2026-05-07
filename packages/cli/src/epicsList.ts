import * as fs from 'fs';
import * as path from 'path';
import type { WorkspaceConfig } from '@agentflow/core';
import type { RunState, StepStatus, RunStatus } from '@agentflow/core';

export type EpicStatus = 'pending' | 'in_progress' | 'done' | 'failed';

export interface EpicStepDetail {
  agent: string;
  status: EpicStatus;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface EpicSummary {
  id: string;
  title: string;
  description: string;
  status: EpicStatus;
  createdAt: string;
  pipeline: string | null;
  agents: string[];
  currentStep: number;
  stepDetails: EpicStepDetail[];
  inputs: Record<string, string>;
  statePath: string;
  epicDir: string;
}

const STATUS_VALUES: ReadonlyArray<EpicStatus> = ['pending', 'in_progress', 'done', 'failed'];

export function epicsRoot(workspaceRoot: string, config?: Partial<WorkspaceConfig> | null): string {
  return path.resolve(workspaceRoot, config?.state?.root ?? 'docs/epics');
}

export function statusFileName(config?: Partial<WorkspaceConfig> | null): string {
  return config?.state?.status_file ?? 'state.json';
}

export function listEpics(workspaceRoot: string, config?: Partial<WorkspaceConfig> | null): EpicSummary[] {
  const dir = epicsRoot(workspaceRoot, config);
  const stateFile = statusFileName(config);
  if (!fs.existsSync(dir)) { return []; }
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => loadEpic(workspaceRoot, config, entry.name, stateFile))
    .filter((epic): epic is EpicSummary => !!epic)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

export function loadEpic(
  workspaceRoot: string,
  config: Partial<WorkspaceConfig> | null | undefined,
  id: string,
  stateFile = statusFileName(config),
): EpicSummary | null {
  const epicDir = path.join(epicsRoot(workspaceRoot, config), id);
  const full = path.join(epicDir, stateFile);
  if (!fs.existsSync(full)) { return null; }
  try {
    const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as Record<string, unknown>;
    const steps = Array.isArray(parsed.stepStates) ? parsed.stepStates as Array<Record<string, unknown>> : [];
    return {
      id: typeof parsed.id === 'string' ? parsed.id : id,
      title: typeof parsed.title === 'string' ? parsed.title : '',
      description: typeof parsed.description === 'string' ? parsed.description : '',
      status: asStatus(parsed.status),
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
      pipeline: typeof parsed.pipeline === 'string' ? parsed.pipeline : null,
      agents: Array.isArray(parsed.agents) ? parsed.agents.map(String) : [],
      currentStep: typeof parsed.currentStep === 'number' ? parsed.currentStep : 0,
      stepDetails: steps.map((step) => ({
        agent: typeof step.agent === 'string' ? step.agent : '',
        status: asStatus(step.status),
        startedAt: typeof step.startedAt === 'string' ? step.startedAt : null,
        finishedAt: typeof step.finishedAt === 'string' ? step.finishedAt : null,
      })),
      inputs: readInputs(epicDir),
      statePath: full,
      epicDir,
    };
  } catch {
    return null;
  }
}

export function createEpicState(args: {
  workspaceRoot: string;
  config: WorkspaceConfig;
  id: string;
  title?: string;
  description?: string;
  pipeline: string;
  agents: string[];
  inputs: Record<string, string>;
}): EpicSummary {
  const epicDir = path.join(epicsRoot(args.workspaceRoot, args.config), args.id);
  fs.mkdirSync(epicDir, { recursive: true });
  const now = new Date().toISOString();
  const state = {
    id: args.id,
    title: args.title ?? '',
    description: args.description ?? '',
    status: 'pending',
    createdAt: now,
    pipeline: args.pipeline,
    agents: args.agents,
    currentStep: 0,
    stepStates: args.agents.map((agent) => ({ agent, status: 'pending', startedAt: null, finishedAt: null })),
  };
  fs.writeFileSync(path.join(epicDir, statusFileName(args.config)), JSON.stringify(state, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(epicDir, 'inputs.json'), JSON.stringify(args.inputs, null, 2) + '\n', 'utf8');
  const loaded = loadEpic(args.workspaceRoot, args.config, args.id);
  if (!loaded) { throw new Error(`Failed to create epic ${args.id}`); }
  return loaded;
}

export function syncEpicFromRun(workspaceRoot: string, config: Partial<WorkspaceConfig> | null | undefined, run: RunState): void {
  const epicId = run.context.epic;
  if (!epicId) { return; }
  const epicDir = path.join(epicsRoot(workspaceRoot, config), epicId);
  const file = path.join(epicDir, statusFileName(config));
  if (!fs.existsSync(file)) { return; }
  try {
    const current = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    current.status = runStatusToEpic(run.status);
    current.pipeline = run.pipelineId;
    current.currentStep = run.currentStepIdx;
    current.agents = run.steps.map((step) => step.agent);
    current.stepStates = run.steps.map((step) => ({
      agent: step.agent,
      status: stepStatusToEpic(step.status),
      startedAt: step.startedAt ?? null,
      finishedAt: step.finishedAt ?? null,
    }));
    fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n', 'utf8');
  } catch {
    // Keep run transitions independent from optional epic state files.
  }
}

function runStatusToEpic(status: RunStatus): EpicStatus {
  if (status === 'completed') { return 'done'; }
  if (status === 'failed' || status === 'cancelled') { return 'failed'; }
  return 'in_progress';
}

function stepStatusToEpic(status: StepStatus): EpicStatus {
  if (status === 'approved') { return 'done'; }
  if (status === 'rejected') { return 'failed'; }
  if (status === 'awaiting_work' || status === 'awaiting_auto_review' || status === 'awaiting_review') { return 'in_progress'; }
  return 'pending';
}

function readInputs(epicDir: string): Record<string, string> {
  const file = path.join(epicDir, 'inputs.json');
  if (!fs.existsSync(file)) { return {}; }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  } catch {
    return {};
  }
}

function asStatus(value: unknown): EpicStatus {
  return STATUS_VALUES.includes(value as EpicStatus) ? value as EpicStatus : 'pending';
}
