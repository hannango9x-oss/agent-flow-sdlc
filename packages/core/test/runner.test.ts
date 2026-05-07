import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ShellRunner, TestScriptRunner, type RunnerContext } from '../src';

function root(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agentflow-runner-'));
}

function ctx(base: string, overrides: Partial<RunnerContext> = {}): RunnerContext {
  return {
    workspaceRoot: base,
    systemPrompt: '',
    message: 'epic=TEST-1',
    env: {},
    ...overrides,
  };
}

describe('runner behavior', () => {
  it('includes stderr in shell runner output', async () => {
    const runner = new ShellRunner();
    const result = await runner.run(ctx(root(), {
      command: 'node -e "console.error(\'ERR_STREAM\'); process.exit(1)"',
    }));

    expect(result.success).toBe(false);
    expect(result.output).toContain('ERR_STREAM');
  });

  it('passes agent env into test script commands and writes the report', async () => {
    const base = root();
    const runner = new TestScriptRunner();
    const result = await runner.run(ctx(base, {
      command: 'node -e "process.stdout.write(process.env.MY_FLAG || \'\'); process.exit(process.env.MY_FLAG === \'yes\' ? 0 : 7)"',
      env: { MY_FLAG: 'yes', AGENTFLOW_TEST_RETRIES: '0' },
    }));

    expect(result.success).toBe(true);
    expect(result.output).toContain('Exit code: 0');
    expect(fs.readFileSync(path.join(base, 'reports', 'TEST-1', 'TEST-RESULT.md'), 'utf8')).toContain('yes');
  });
});
