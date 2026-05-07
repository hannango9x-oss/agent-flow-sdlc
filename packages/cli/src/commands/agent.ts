import { Command } from 'commander';
import chalk from 'chalk';
import { validateWorkspace, WorkspaceLoader } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { loadAgentPrompt, parseContext } from '../runHelpers';
import { asArray, existingIds, requireYaml, updateYaml } from '../yamlIO';

export function registerAgent(program: Command): void {
  const cmd = program.command('agent').description('Manage and run agents');

  cmd.command('add')
    .requiredOption('--id <id>', 'agent id')
    .requiredOption('--name <name>', 'display name')
    .requiredOption('--skills <ids>', 'comma-separated skill ids')
    .option('--runner <type>', 'openai, anthropic, groq, claude, shell, custom, or test_script', 'openai')
    .option('--model <model>', 'model name for openai/anthropic')
    .option('--command <cmd>', 'shell command when runner=shell')
    .option('--runner-path <file>', 'custom runner path when runner=custom')
    .option('--description <text>', 'description')
    .action((opts: {
      id: string; name: string; skills: string; runner: string; model?: string; command?: string; runnerPath?: string; description?: string;
    }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      updateYaml(root, (doc) => {
      const agents = asArray(doc, 'agents');
      if (existingIds(agents).has(opts.id)) {
        console.error(chalk.red(`Agent "${opts.id}" already exists.`));
        process.exit(1);
      }
      const skillIds = opts.skills.split(',').map((s) => s.trim()).filter(Boolean);
      const knownSkills = existingIds(asArray(doc, 'skills'));
      const missing = skillIds.filter((id) => !knownSkills.has(id));
      if (missing.length) {
        console.error(chalk.red(`Unknown skills: ${missing.join(', ')}`));
        process.exit(1);
      }

      const agent: Record<string, unknown> = {
        id: opts.id,
        name: opts.name,
        skills: skillIds,
        runner: opts.runner,
      };
      if (opts.command) { agent.command = opts.command; }
      if (opts.model) { agent.model = opts.model; }
      if (opts.runnerPath) { agent.runner_path = opts.runnerPath; }
      if (opts.description) { agent.description = opts.description; }

      agents.push(agent);
      validateWorkspace(doc, '.agentflow/workspace.yaml');
      });
      console.log(chalk.green(`Added agent ${opts.id}`));
    });

  cmd.command('list').option('--json', 'raw JSON').action((opts: { json?: boolean }, actionCmd: Command) => {
    const agents = asArray(requireYaml(resolveWorkspaceRoot(actionCmd)), 'agents');
    if (opts.json) { console.log(JSON.stringify(agents, null, 2)); return; }
    agents.forEach((a) => console.log(`${String(a.id).padEnd(20)} ${chalk.dim(String(a.runner ?? 'claude'))} ${chalk.dim(String((a.skills as string[] | undefined)?.join(',') ?? ''))}`));
  });

  cmd.command('show <id>').action((id: string, _opts, actionCmd: Command) => {
    const agent = asArray(requireYaml(resolveWorkspaceRoot(actionCmd)), 'agents').find((a) => a.id === id);
    if (!agent) {
      console.error(chalk.red(`Agent "${id}" not found.`));
      process.exit(1);
    }
    console.log(JSON.stringify(agent, null, 2));
  });

  cmd.command('remove <id>').action((id: string, _opts, actionCmd: Command) => {
    const root = resolveWorkspaceRoot(actionCmd);
    updateYaml(root, (doc) => {
      doc.agents = asArray(doc, 'agents').filter((a) => a.id !== id);
    });
    console.log(chalk.green(`Removed agent ${id}`));
  });

  cmd.command('run <agentId>')
    .option('--message <text>', 'message sent to the runner')
    .option('--context <pairs>', 'context pairs, e.g. epic=ABC-1')
    .option('--dry-run', 'print prompt without executing')
    .action(async (agentId: string, opts: { message?: string; context?: string; dryRun?: boolean }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      const agent = ws.config.agents.find((a) => a.id === agentId);
      if (!agent) {
        console.error(chalk.red(`Agent "${agentId}" not found`));
        process.exit(1);
      }
      const prompt = loadAgentPrompt(ws, agent);
      const context = parseContext(opts.context);
      const contextMessage = Object.entries(context).map(([k, v]) => `${k}=${v}`).join(' ');
      const message = opts.message ?? contextMessage ?? `Run agent ${agentId}`;
      const env = ws.envResolver.resolveLayered(ws.config.environment, agent.env);

      if (opts.dryRun) {
        console.log(chalk.bold('System prompt\n'));
        console.log(prompt);
        console.log(chalk.bold('\nMessage\n'));
        console.log(message);
        return;
      }

      const runner = await ws.runners.resolve(agent);
      const result = await runner.run({ workspaceRoot: root, systemPrompt: prompt, message, env, model: agent.model, command: agent.command });
      if (!result.success) { process.exit(1); }
    });
}
