import { Command } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import chalk from 'chalk';
import {
  WorkspaceLoader,
  RunStateStore,
  RUN_ID_PATTERN,
  normalizeStep,
  startRun,
  markStepDone,
  approveStep,
  rejectStep,
  rerunStep,
  submitAutoReviewVerdict,
  runAutoReview,
  PipelineRunError,
  type RunnerResult,
} from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { loadAgentPrompt, parseContext, printRun, requirePipeline, requireRun, requireStepIdx } from '../runHelpers';
import { saveRunAndSyncEpic } from '../services/runPersistence';
import { buildTraceability } from '../intakeStore';

export function registerRun(program: Command): void {
  const cmd = program.command('run').description('Manage pipeline runs');

  cmd.command('start <pipelineId>')
    .option('--id <runId>', 'run id')
    .option('--context <pairs>', 'context pairs, e.g. epic=ABC-1')
    .action((pipelineId: string, opts: { id?: string; context?: string }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const pipeline = requirePipeline(root, pipelineId);
      const runId = opts.id ?? `${pipelineId}-${Date.now()}`;
      if (!RUN_ID_PATTERN.test(runId)) {
        console.error(chalk.red(`Invalid run id "${runId}"`));
        process.exit(1);
      }
      const state = startRun({ runId, pipeline, context: parseContext(opts.context) });
      saveRunAndSyncEpic(root, state);
      printRun(state);
    });

  cmd.command('exec <runId>')
    .option('--message <text>', 'override runner message')
    .option('--auto-approve', 'auto approve human review gates')
    .option('--dry-run', 'print prompt without executing')
    .option('--retries <count>', 'retry failed runner attempts before stopping', '0')
    .option('--timeout <ms>', 'timeout per runner attempt in milliseconds')
    .option('--until <step>', 'stop after this step completes; accepts step index or agent id')
    .action(async (runId: string, opts: ExecOptionsRaw, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      await RunStateStore.withRunLockAsync(root, runId, () =>
        execLoop(root, runId, normalizeExecOptions(root, runId, opts)),
      );
    });

  cmd.command('mark-done <runId>')
    .description('Validate current step artifacts, then advance or await review')
    .action((runId: string, _opts, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const state = requireRun(root, runId);
      const pipeline = requirePipeline(root, state.pipelineId);
      try {
        const next = markStepDone({ state, pipeline, workspaceRoot: root });
        snapshotProducedArtifacts(root, next);
        saveRunAndSyncEpic(root, next);
        printRun(next);
      } catch (err) {
        if (err instanceof PipelineRunError && err.missing?.length) {
          console.error(chalk.red('Missing artifacts:'));
          err.missing.forEach((m) => console.error(`  ${m}`));
        } else {
          console.error(chalk.red(err instanceof Error ? err.message : String(err)));
        }
        process.exit(1);
      }
    });

  cmd.command('approve <runId>').action((runId: string, _opts, actionCmd: Command) => {
    const root = resolveWorkspaceRoot(actionCmd);
    const state = requireRun(root, runId);
    const next = approveStep({ state, pipeline: requirePipeline(root, state.pipelineId) });
    saveRunAndSyncEpic(root, next);
    printRun(next);
  });

  cmd.command('reject <runId>').requiredOption('--reason <text>', 'reason').action((runId: string, opts: { reason: string }, actionCmd: Command) => {
    const root = resolveWorkspaceRoot(actionCmd);
    const next = rejectStep({ state: requireRun(root, runId), reason: opts.reason });
    saveRunAndSyncEpic(root, next);
    printRun(next);
  });

  cmd.command('rerun <runId>').option('--feedback <text>', 'feedback').action((runId: string, opts: { feedback?: string }, actionCmd: Command) => {
    const root = resolveWorkspaceRoot(actionCmd);
    const next = rerunStep({ state: requireRun(root, runId), feedback: opts.feedback });
    saveRunAndSyncEpic(root, next);
    printRun(next);
  });

  cmd.command('open <runId>').action((runId: string, _opts, actionCmd: Command) => {
    const root = resolveWorkspaceRoot(actionCmd);
    console.log(JSON.stringify(requireRun(root, runId), null, 2));
  });

  cmd.command('delete <runId>')
    .description('Delete a run state file')
    .option('--force', 'delete even when the run is active')
    .action((runId: string, opts: { force?: boolean }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const state = requireRun(root, runId);
      if (state.status === 'running' && !opts.force) {
        console.error(chalk.yellow(`Run "${runId}" is still running. Use --force to delete it.`));
        process.exit(1);
      }
      RunStateStore.delete(root, runId);
      console.log(chalk.green(`Deleted run ${runId}`));
    });

  cmd.command('cancel <runId>')
    .description('Mark a run as cancelled')
    .option('--reason <text>', 'optional cancellation reason')
    .action((runId: string, opts: { reason?: string }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      RunStateStore.withRunLock(root, runId, () => {
        const state = requireRun(root, runId);
        state.status = 'cancelled';
        const step = state.steps[state.currentStepIdx];
        if (step && opts.reason) { step.feedback = opts.reason; }
        saveRunAndSyncEpic(root, state);
        printRun(state);
      });
    });
}

export interface ExecOptions {
  message?: string;
  autoApprove?: boolean;
  dryRun?: boolean;
  retries: number;
  timeoutMs?: number;
  untilIdx?: number;
}

export interface ExecOptionsRaw {
  message?: string;
  autoApprove?: boolean;
  dryRun?: boolean;
  retries?: string;
  timeout?: string;
  until?: string;
}

function normalizeExecOptions(root: string, runId: string, opts: ExecOptionsRaw): ExecOptions {
  const state = requireRun(root, runId);
  const retries = Math.max(0, Number(opts.retries ?? '0') || 0);
  const timeoutMs = opts.timeout ? Math.max(1, Number(opts.timeout) || 0) : undefined;
  const untilIdx = opts.until ? requireStepIdx(state, opts.until) : undefined;
  return {
    message: opts.message,
    autoApprove: opts.autoApprove,
    dryRun: opts.dryRun,
    retries,
    timeoutMs,
    untilIdx,
  };
}

export function buildExecOptions(root: string, runId: string, opts: ExecOptionsRaw): ExecOptions {
  return normalizeExecOptions(root, runId, opts);
}

export async function execRunOnceLocked(root: string, runId: string, opts: ExecOptions): Promise<boolean> {
  const before = requireRun(root, runId);
  await execLoop(root, runId, { ...opts, untilIdx: before.currentStepIdx });
  const after = requireRun(root, runId);
  return after.updatedAt !== before.updatedAt || after.status !== before.status || after.currentStepIdx !== before.currentStepIdx;
}

async function execLoop(root: string, runId: string, opts: ExecOptions): Promise<void> {
  while (true) {
    const state = requireRun(root, runId);
    if (state.status === 'cancelled') {
      console.log(chalk.yellow(`Run "${runId}" is cancelled.`));
      return;
    }
    if (state.status === 'completed') {
      printRun(state);
      return;
    }

    const step = state.steps[state.currentStepIdx];
    const pipeline = requirePipeline(root, state.pipelineId);

    if (opts.dryRun && step.status !== 'awaiting_work') {
      console.log(chalk.bold(`Step ${step.stepIdx}: ${step.agent}`));
      console.log(chalk.dim(`status: ${step.status}`));
      console.log(chalk.dim('dry-run: no state changes will be written'));
      return;
    }

    if (step.status === 'awaiting_auto_review') {
      const verdict = await runAutoReview({ workspaceRoot: root, state, pipeline });
      const next = submitAutoReviewVerdict({ state, pipeline, verdict });
      saveRunAndSyncEpic(root, next);
      console.log(verdict.decision === 'pass' ? chalk.green(`auto-review pass: ${verdict.reason}`) : chalk.red(`auto-review reject: ${verdict.reason}`));
      if (opts.untilIdx === state.currentStepIdx) { return; }
      continue;
    }

    if (step.status === 'awaiting_review') {
      if (!opts.autoApprove) {
        console.log(chalk.yellow(`Step "${step.agent}" awaiting review. Run: agentflow run approve ${runId}`));
        return;
      }
      const next = approveStep({ state, pipeline });
      saveRunAndSyncEpic(root, next);
      if (opts.untilIdx === state.currentStepIdx) { return; }
      continue;
    }

    if (step.status === 'rejected') {
      console.log(chalk.red(`Step "${step.agent}" rejected. Run: agentflow run rerun ${runId}`));
      return;
    }

    if (step.status !== 'awaiting_work') {
      throw new Error(`Cannot execute step in status ${step.status}`);
    }

    const ok = await execStep(root, runId, opts);
    if (!ok) { throw new Error(`Step "${step.agent}" failed`); }
    if (opts.dryRun) { return; }
    if (opts.untilIdx === state.currentStepIdx) { return; }
  }
}

async function execStep(root: string, runId: string, opts: ExecOptions): Promise<boolean> {
  const ws = WorkspaceLoader.load(root);
  const state = requireRun(root, runId);
  const step = state.steps[state.currentStepIdx];
  const pipeline = requirePipeline(root, state.pipelineId);
  const agent = ws.config.agents.find((a) => a.id === step.agent);
  if (!agent) { throw new Error(`Agent "${step.agent}" missing from workspace`); }

  const prompt = loadAgentPrompt(ws, agent);
  const context = Object.entries(state.context).map(([k, v]) => `${k}=${v}`).join(' ');
  const message = opts.message ?? (context || `Run step ${step.agent}`);
  const env = ws.envResolver.resolveLayered(ws.config.environment, agent.env);
  const policy = ws.runners.resolvePolicy(agent);

  if (opts.dryRun) {
    console.log(chalk.bold(`Step ${step.stepIdx}: ${step.agent}`));
    console.log(chalk.dim(`runner: ${agent.runner}`));
    console.log(chalk.dim(`provider: ${policy.provider}`));
    console.log(chalk.dim(`model: ${policy.model ?? agent.model ?? 'default'}`));
    if (policy.fallbackModel) { console.log(chalk.dim(`fallback model: ${policy.fallbackModel}`)); }
    console.log(chalk.bold('\nSystem prompt\n'));
    console.log(prompt);
    console.log(chalk.bold('\nMessage\n'));
    console.log(message);
    return true;
  }

  console.log(chalk.bold(`\nRunning step ${step.stepIdx}: ${step.agent}`));
  const runner = await ws.runners.resolve(agent);
  let result = { success: false, output: 'not run' } as RunnerResult;
  for (let attempt = 1; attempt <= opts.retries + 1; attempt++) {
    const startedAt = new Date().toISOString();
    result = await withTimeout(
      runner.run({
        workspaceRoot: root,
        systemPrompt: prompt,
        message,
        env,
        model: policy.model ?? agent.model,
        command: agent.command,
        timeoutMs: opts.timeoutMs,
        fallbackModel: policy.fallbackModel,
      }),
      opts.timeoutMs,
    );
    writeExecutionLog(root, {
      runId,
      stepIdx: step.stepIdx,
      agent: step.agent,
      revision: step.revision,
      runner: agent.runner,
      attempt,
      maxAttempts: opts.retries + 1,
      timeoutMs: opts.timeoutMs ?? null,
      startedAt,
      finishedAt: new Date().toISOString(),
      success: result.success,
      code: result.code ?? null,
      message,
      output: result.output,
      model: result.model ?? policy.model ?? agent.model ?? null,
      usage: estimateUsageCost(result.usage, ws.config.providers?.[policy.provider]),
    });
    if (result.success) { break; }
    if (attempt <= opts.retries) {
      console.error(chalk.yellow(`Attempt ${attempt} failed; retrying...`));
    }
  }
  if (!result.success) { return false; }

  try {
    materializeAiArtifact(root, state, pipeline, agent.runner, result.output);
    const next = markStepDone({ state: requireRun(root, runId), pipeline, workspaceRoot: root });
    snapshotProducedArtifacts(root, next);
    saveRunAndSyncEpic(root, next);
    return true;
  } catch (err) {
    if (err instanceof PipelineRunError && err.missing?.length) {
      console.error(chalk.red('Missing artifacts:'));
      err.missing.forEach((m) => console.error(`  ${m}`));
      return false;
    }
    throw err;
  }
}

function materializeAiArtifact(
  root: string,
  state: ReturnType<typeof requireRun>,
  pipeline: ReturnType<typeof requirePipeline>,
  runner: string,
  output: string,
): void {
  if (!['openai', 'anthropic', 'groq', 'claude'].includes(runner)) { return; }
  const norm = normalizeStep(pipeline.steps[state.currentStepIdx]);
  const targets = norm.produces.map((p) => ({
    rel: p.replace(/\{([^}]+)\}/g, (_, key) => state.context[key] ?? `{${key}}`),
    abs: path.resolve(root, p.replace(/\{([^}]+)\}/g, (_, key) => state.context[key] ?? `{${key}}`)),
  }));
  if (materializeJsonArtifacts(root, state, targets, output)) { return; }
  const target = targets.map((item) => item.abs).find((file) => !fs.existsSync(file));
  if (!target) { return; }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, output.endsWith('\n') ? output : `${output}\n`, 'utf8');
}

function materializeJsonArtifacts(
  root: string,
  state: ReturnType<typeof requireRun>,
  targets: Array<{ rel: string; abs: string }>,
  output: string,
): boolean {
  const parsed = parseObjectOutput(output);
  if (!parsed) { return false; }
  const wrote: string[] = [];
  for (const target of targets) {
    const key = artifactJsonKey(target.rel);
    const value = key ? parsed[key] : undefined;
    if (typeof value !== 'string') { continue; }
    fs.mkdirSync(path.dirname(target.abs), { recursive: true });
    fs.writeFileSync(target.abs, value.endsWith('\n') ? value : `${value}\n`, 'utf8');
    wrote.push(target.rel);
  }
  const epic = state.context.epic;
  if (epic && wrote.length && targets.some((target) => /TRACEABILITY\.json$|TRACEABILITY\.md$|READINESS-CHECK\.md$/.test(target.rel))) {
    buildTraceability(root, WorkspaceLoader.load(root).config, epic);
  }
  return wrote.length > 0;
}

function parseObjectOutput(output: string): Record<string, unknown> | null {
  const candidates = [output.trim(), extractJsonFence(output)];
  for (const candidate of candidates) {
    if (!candidate) { continue; }
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) { return parsed as Record<string, unknown>; }
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

function extractJsonFence(output: string): string {
  return output.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim() ?? '';
}

function artifactJsonKey(rel: string): string | null {
  const name = path.basename(rel).toUpperCase();
  if (name === 'DOMAIN-MODEL.MD') { return 'domainModel'; }
  if (name === 'BUSINESS-RULES.MD') { return 'businessRules'; }
  if (name === 'ACCEPTANCE-CRITERIA.MD') { return 'acceptanceCriteria'; }
  if (name === 'GAP-ANALYSIS.MD') { return 'gapAnalysis'; }
  if (name === 'IMPLEMENTATION-BRIEF.MD') { return 'implementationBrief'; }
  return null;
}

function snapshotProducedArtifacts(root: string, state: ReturnType<typeof requireRun>): void {
  const step = state.steps[state.currentStepIdx];
  if (!step) { return; }
  const base = path.join(root, '.agentflow', 'artifacts', state.runId, String(step.stepIdx), `rev-${step.revision}`);
  for (const rel of step.artifactsProduced) {
    const source = path.isAbsolute(rel) ? rel : path.resolve(root, rel);
    if (!fs.existsSync(source) || !fs.statSync(source).isFile()) { continue; }
    const target = path.join(base, safeArtifactSnapshotRel(rel));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
  }
}

function safeArtifactSnapshotRel(rel: string): string {
  const input = path.isAbsolute(rel) ? rel.replace(/^([/\\])+/, '') : rel;
  return input.split(/[\\/]+/).filter((part) => part && part !== '.' && part !== '..').join(path.sep);
}

function estimateUsageCost(
  usage: { inputTokens?: number; outputTokens?: number; totalTokens?: number; estimatedCost?: number } | undefined,
  provider: { cost_per_1k_input?: number; cost_per_1k_output?: number } | undefined,
): typeof usage {
  if (!usage) { return undefined; }
  if (!provider) { return usage; }
  const input = usage.inputTokens ?? 0;
  const output = usage.outputTokens ?? 0;
  const estimatedCost = (input / 1000) * (provider.cost_per_1k_input ?? 0) + (output / 1000) * (provider.cost_per_1k_output ?? 0);
  return estimatedCost > 0 ? { ...usage, estimatedCost } : usage;
}

async function withTimeout<T extends { success: boolean; output: string }>(
  promise: Promise<T>,
  timeoutMs: number | undefined,
): Promise<T> {
  if (!timeoutMs) { return promise; }
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve({ success: false, output: `Timed out after ${timeoutMs}ms` } as T), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) { clearTimeout(timer); }
  }
}

function writeExecutionLog(root: string, entry: Record<string, unknown>): void {
  const safeRunId = String(entry.runId).replace(/[^A-Za-z0-9._-]/g, '_');
  const stepIdx = String(entry.stepIdx);
  const revision = String(entry.revision);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(root, '.agentflow', 'logs', safeRunId);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${stamp}-step${stepIdx}-rev${revision}.json`);
  fs.writeFileSync(file, JSON.stringify(entry, null, 2) + '\n', 'utf8');
}
