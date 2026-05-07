import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { Command } from 'commander';
import chalk from 'chalk';
import { RunStateStore, WorkspaceLoader, WORKSPACE_DIR, WORKSPACE_FILENAME } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';

interface Check {
  label: string;
  pass: boolean;
  info?: string;
}

function ok(label: string, info?: string): Check { return { label, pass: true, info }; }
function fail(label: string, info?: string): Check { return { label, pass: false, info }; }

function print(title: string, checks: Check[]): void {
  console.log(chalk.bold(`\n${title}`));
  for (const check of checks) {
    const icon = check.pass ? chalk.green('ok') : chalk.red('fail');
    console.log(`  ${icon.padEnd(9)} ${check.label}${check.info ? chalk.dim(`  ${check.info}`) : ''}`);
  }
}

export function registerDoctor(program: Command): void {
  program.command('doctor').description('Check workspace, skills, runners, Claude, and runtime').action((_opts, cmd: Command) => {
    const root = resolveWorkspaceRoot(cmd);
    const workspaceFile = path.join(root, WORKSPACE_DIR, WORKSPACE_FILENAME);
    const workspaceChecks: Check[] = [];
    let ws: ReturnType<typeof WorkspaceLoader.load> | null = null;

    if (!fs.existsSync(workspaceFile)) {
      workspaceChecks.push(fail(`${WORKSPACE_DIR}/${WORKSPACE_FILENAME} exists`, 'run: agentflow init'));
    } else {
      workspaceChecks.push(ok(`${WORKSPACE_DIR}/${WORKSPACE_FILENAME} exists`));
      try {
        ws = WorkspaceLoader.load(root);
        workspaceChecks.push(ok('workspace parses and validates', `${ws.config.agents.length} agents, ${ws.config.pipelines.length} pipelines`));
      } catch (err) {
        workspaceChecks.push(fail('workspace parses and validates', err instanceof Error ? err.message : String(err)));
      }
    }
    print('Workspace', workspaceChecks);

    const assetChecks: Check[] = [];
    if (ws) {
      for (const skill of ws.config.skills) {
        if (!skill.path) {
          assetChecks.push(ok(`skill ${skill.id}`, 'builtin'));
          continue;
        }
        const file = path.isAbsolute(skill.path) ? skill.path : path.resolve(root, skill.path);
        assetChecks.push(fs.existsSync(file) ? ok(`skill ${skill.id}`, skill.path) : fail(`skill ${skill.id}`, skill.path));
      }
      for (const agent of ws.config.agents) {
        if (agent.runner === 'custom' && agent.runner_path) {
          const file = path.isAbsolute(agent.runner_path) ? agent.runner_path : path.resolve(root, agent.runner_path);
          assetChecks.push(fs.existsSync(file) ? ok(`runner ${agent.id}`, agent.runner_path) : fail(`runner ${agent.id}`, agent.runner_path));
        }
      }
    }
    if (assetChecks.length) { print('Assets', assetChecks); }

    const providerChecks: Check[] = [];
    const workspaceEnv = ws ? ws.envResolver.resolveLayered(ws.config.environment, {}) : {};
    const effectiveProviders = ws
      ? new Set(ws.config.agents
        .filter((a) => ['openai', 'anthropic', 'groq', 'claude'].includes(a.runner))
        .map((a) => ws!.runners.resolvePolicy(a).provider))
      : new Set<string>();
    if (effectiveProviders.has('openai')) {
      providerChecks.push(workspaceEnv.OPENAI_API_KEY ? ok('OPENAI_API_KEY set') : fail('OPENAI_API_KEY set', 'required for runner: openai'));
    }
    if (effectiveProviders.has('anthropic')) {
      providerChecks.push(workspaceEnv.ANTHROPIC_API_KEY ? ok('ANTHROPIC_API_KEY set') : fail('ANTHROPIC_API_KEY set', 'required for runner: anthropic'));
    }
    if (effectiveProviders.has('groq')) {
      providerChecks.push(workspaceEnv.GROQ_API_KEY ? ok('GROQ_API_KEY set') : fail('GROQ_API_KEY set', 'required for runner/provider: groq'));
    }
    const claudeChecks: Check[] = [];
    try {
      const claude = execSync('which claude', { encoding: 'utf8', timeout: 3000 }).trim();
      claudeChecks.push(ok('claude on PATH', claude));
    } catch {
      claudeChecks.push(fail('claude on PATH', 'required only for runner: claude'));
    }
    if (providerChecks.length) { print('Providers', providerChecks); }
    if (ws?.config.agents.some((a) => a.runner === 'claude')) { print('Claude CLI', claudeChecks); }

    const runs = RunStateStore.list(root);
    print('Runs', [
      ok(`${runs.length} readable run file${runs.length === 1 ? '' : 's'}`),
      ...runs.filter((r) => r.status === 'running').slice(0, 5).map((r) => ok(`active run ${r.runId}`, r.steps[r.currentStepIdx]?.status)),
    ]);

    const all = [...workspaceChecks, ...assetChecks, ...providerChecks, ...(ws?.config.agents.some((a) => a.runner === 'claude') ? claudeChecks : [])];
    if (all.some((c) => !c.pass)) { process.exit(1); }
  });
}
