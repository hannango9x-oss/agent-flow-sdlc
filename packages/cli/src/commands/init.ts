import * as fs from 'fs';
import * as path from 'path';
import { Command } from 'commander';
import chalk from 'chalk';
import { WORKSPACE_DIR } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { writeYaml } from '../yamlIO';

const TEST_EXECUTOR_SKILL = `# Test Executor

You are a QA automation agent. Read the test plan and execute the relevant
test command for this repository. Capture the result, failures, and next
actions in reports/{epic}/TEST-RESULT.md.
`;

const ANALYZER_SKILL = `# Test Result Analyzer

Analyze reports/{epic}/TEST-RESULT.md. Decide whether the result is release
ready. Write reports/{epic}/TEST-ANALYSIS.md with pass/fail rationale.
`;

const CHECK_TEST_RESULT = `export default async function ({ workspaceRoot, state }) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const epic = state.context.epic || state.runId;
  const file = path.join(workspaceRoot, 'reports', epic, 'TEST-RESULT.md');
  if (!fs.existsSync(file)) {
    return { decision: 'reject', reason: 'TEST-RESULT.md was not produced.' };
  }
  const text = fs.readFileSync(file, 'utf8');
  if (/Exit code:\\s*0/.test(text)) {
    return { decision: 'pass', reason: 'Test command exited with code 0.' };
  }
  return { decision: 'reject', reason: 'Test command did not exit with code 0.' };
}
`;

export function registerInit(program: Command): void {
  program.command('init').description('Create a starter .agentflow workspace').action((_opts, cmd) => {
    const root = resolveWorkspaceRoot(cmd);
    const skillsDir = path.join(root, WORKSPACE_DIR, 'skills');
    const validatorsDir = path.join(root, WORKSPACE_DIR, 'validators');
    fs.mkdirSync(skillsDir, { recursive: true });
    fs.mkdirSync(validatorsDir, { recursive: true });
    fs.mkdirSync(path.join(root, WORKSPACE_DIR, 'runs'), { recursive: true });
    fs.mkdirSync(path.join(root, WORKSPACE_DIR, 'logs'), { recursive: true });

    fs.writeFileSync(path.join(skillsDir, 'test-executor.md'), TEST_EXECUTOR_SKILL, 'utf8');
    fs.writeFileSync(path.join(skillsDir, 'test-analyzer.md'), ANALYZER_SKILL, 'utf8');
    fs.writeFileSync(path.join(validatorsDir, 'check-test-result.mjs'), CHECK_TEST_RESULT, 'utf8');

    writeYaml(root, {
      version: '1.0',
      name: path.basename(root),
      environment: {
        AGENTFLOW_TEST_COMMAND: '${env:AGENTFLOW_TEST_COMMAND}',
        AGENTFLOW_TEST_RETRIES: '${env:AGENTFLOW_TEST_RETRIES}',
        OPENAI_API_KEY: '${env:OPENAI_API_KEY}',
        ANTHROPIC_API_KEY: '${env:ANTHROPIC_API_KEY}',
      },
      state: {
        entity: 'epic',
        root: 'docs/epics',
        status_file: 'state.json',
      },
      sidebar: {
        views: [
          { type: 'agents-list' },
          { type: 'skills-list' },
          { type: 'pipelines-list' },
          { type: 'run-history' },
          { type: 'state-tree', state: 'epic', label: 'Epics' },
        ],
      },
      providers: {
        openai: {
          provider: 'openai',
          default_model: 'gpt-5.4-mini',
          fallback_model: 'gpt-5.4-mini',
          api_key_env: 'OPENAI_API_KEY',
        },
        anthropic: {
          provider: 'anthropic',
          default_model: 'claude-sonnet-4-5',
          fallback_model: 'claude-haiku-4-5',
          api_key_env: 'ANTHROPIC_API_KEY',
        },
      },
      model_routing: {
        'analyze-tests': { provider: 'openai', model: 'gpt-5.4-mini' },
      },
      skills: [
        { id: 'test-executor', path: './.agentflow/skills/test-executor.md' },
        { id: 'test-analyzer', path: './.agentflow/skills/test-analyzer.md' },
      ],
      slash_commands: [
        { name: '/test', pipeline: 'test-pipeline' },
      ],
      agents: [
        {
          id: 'execute-tests',
          name: 'Execute Tests',
          skills: ['test-executor'],
          runner: 'test_script',
          description: 'Runs the project test command and writes TEST-RESULT.md',
        },
        {
          id: 'analyze-tests',
          name: 'Analyze Test Results',
          skills: ['test-analyzer'],
          runner: 'openai',
          model: 'gpt-5.4-mini',
          description: 'Analyzes test result and writes a decision report',
        },
      ],
      pipelines: [
        {
          id: 'test-pipeline',
          steps: [
            {
              agent: 'execute-tests',
              produces: ['reports/{epic}/TEST-RESULT.md'],
              auto_review: true,
              auto_review_runner: './.agentflow/validators/check-test-result.mjs',
            },
            {
              agent: 'analyze-tests',
              requires: ['reports/{epic}/TEST-RESULT.md'],
              produces: ['reports/{epic}/TEST-ANALYSIS.md'],
              human_review: true,
            },
          ],
          on_failure: 'stop',
        },
      ],
    });

    console.log(chalk.green('Created .agentflow workspace'));
    console.log(chalk.dim('Next: agentflow validate'));
  });
}
