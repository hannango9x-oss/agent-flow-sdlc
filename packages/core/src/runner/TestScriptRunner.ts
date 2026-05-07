import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import type { AgentRunner, RunnerContext, RunnerResult } from './types';

interface TestAttempt {
  attempt: number;
  command: string;
  code: number | null;
  output: string;
}

export class TestScriptRunner implements AgentRunner {
  async run(ctx: RunnerContext): Promise<RunnerResult> {
    const command = ctx.command || ctx.env.AGENTFLOW_TEST_COMMAND || discoverTestCommand(ctx.workspaceRoot);
    if (!command) {
      return { success: false, output: 'No test command discovered. Set agent.command or AGENTFLOW_TEST_COMMAND.' };
    }

    const retries = Math.max(0, Number(ctx.env.AGENTFLOW_TEST_RETRIES ?? '1') || 0);
    const epic = extractContextValue(ctx.message, 'epic') || 'DEMO';
    const attempts: TestAttempt[] = [];
    let passed = false;

    for (let attempt = 1; attempt <= retries + 1; attempt++) {
      const result = await runShell(command, ctx.workspaceRoot, ctx.env, ctx.timeoutMs);
      attempts.push({ attempt, command, code: result.code, output: result.output });
      process.stdout.write(result.output);
      if (result.code === 0) {
        passed = true;
        break;
      }
    }

    const parsed = parseTestOutput(ctx.workspaceRoot, attempts.map((a) => a.output).join('\n'));
    const report = renderReport({ command, attempts, parsed, flaky: attempts.length > 1 && passed });
    const outDir = path.join(ctx.workspaceRoot, 'reports', epic);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'TEST-RESULT.md'), report, 'utf8');

    return {
      success: passed,
      output: report,
      code: attempts[attempts.length - 1]?.code ?? null,
    };
  }
}

function discoverTestCommand(root: string): string | null {
  if (fs.existsSync(path.join(root, 'package.json'))) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
      const scripts = pkg.scripts ?? {};
      if (scripts.test) {
        if (fs.existsSync(path.join(root, 'pnpm-lock.yaml'))) { return 'pnpm test'; }
        if (fs.existsSync(path.join(root, 'yarn.lock'))) { return 'yarn test'; }
        if (fs.existsSync(path.join(root, 'bun.lockb'))) { return 'bun test'; }
        return 'npm test';
      }
      if (scripts.vitest) { return packageManager(root, 'vitest'); }
      if (scripts['test:unit']) { return `${packageManagerBin(root)} run test:unit`; }
    } catch {
      return null;
    }
  }
  if (fs.existsSync(path.join(root, 'pytest.ini')) || fs.existsSync(path.join(root, 'pyproject.toml'))) { return 'pytest'; }
  if (fs.existsSync(path.join(root, 'go.mod'))) { return 'go test ./...'; }
  if (fs.existsSync(path.join(root, 'Cargo.toml'))) { return 'cargo test'; }
  return null;
}

function packageManager(root: string, script: string): string {
  return `${packageManagerBin(root)} run ${script}`;
}

function packageManagerBin(root: string): string {
  if (fs.existsSync(path.join(root, 'pnpm-lock.yaml'))) { return 'pnpm'; }
  if (fs.existsSync(path.join(root, 'yarn.lock'))) { return 'yarn'; }
  if (fs.existsSync(path.join(root, 'bun.lockb'))) { return 'bun'; }
  return 'npm';
}

function runShell(command: string, cwd: string, env: Record<string, string>, timeoutMs?: number): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd, env: { ...process.env, ...env }, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const timer = timeoutMs ? setTimeout(() => child.kill('SIGTERM'), timeoutMs) : null;
    child.stdout.on('data', (d) => { output += d.toString(); });
    child.stderr.on('data', (d) => { output += d.toString(); });
    child.on('close', (code) => {
      if (timer) { clearTimeout(timer); }
      resolve({ code, output });
    });
  });
}

function parseTestOutput(root: string, output: string): { framework: string; passed?: number; failed?: number; skipped?: number; failures: string[]; junitFiles: string[] } {
  const junitFiles = findJUnitFiles(root);
  const junit = parseJUnit(junitFiles);
  if (junit) { return { ...junit, framework: 'junit', junitFiles }; }

  const vitest = /Test Files\s+(\d+) failed\s+\|\s+(\d+) passed/.exec(output) || /Tests\s+(\d+) failed\s+\|\s+(\d+) passed/.exec(output);
  if (vitest) {
    return { framework: 'vitest', failed: Number(vitest[1]), passed: Number(vitest[2]), failures: extractFailures(output), junitFiles };
  }
  const jest = /Tests:\s+(?:(\d+) failed,\s*)?(?:(\d+) skipped,\s*)?(?:(\d+) passed,)/.exec(output);
  if (jest) {
    return { framework: 'jest', failed: Number(jest[1] ?? 0), skipped: Number(jest[2] ?? 0), passed: Number(jest[3] ?? 0), failures: extractFailures(output), junitFiles };
  }
  const playwright = /(\d+) failed.*?(\d+) passed/s.exec(output);
  if (/playwright/i.test(output) && playwright) {
    return { framework: 'playwright', failed: Number(playwright[1]), passed: Number(playwright[2]), failures: extractFailures(output), junitFiles };
  }
  return { framework: 'unknown', failures: extractFailures(output), junitFiles };
}

function findJUnitFiles(root: string): string[] {
  const out: string[] = [];
  const roots = ['reports', 'test-results', 'coverage', '.'];
  for (const rel of roots) {
    const dir = path.join(root, rel);
    if (!fs.existsSync(dir)) { continue; }
    walk(dir, out, 4);
  }
  return out.filter((f) => /junit|test-results|results/i.test(path.basename(f)) && f.endsWith('.xml')).slice(0, 20);
}

function walk(dir: string, out: string[], depth: number): void {
  if (depth < 0) { return; }
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.name === 'node_modules' || item.name === '.git') { continue; }
    const full = path.join(dir, item.name);
    if (item.isDirectory()) { walk(full, out, depth - 1); }
    else if (item.isFile()) { out.push(full); }
  }
}

function parseJUnit(files: string[]): { passed: number; failed: number; skipped: number; failures: string[] } | null {
  if (!files.length) { return null; }
  let tests = 0;
  let failed = 0;
  let skipped = 0;
  const failures: string[] = [];
  for (const file of files) {
    const xml = fs.readFileSync(file, 'utf8');
    for (const suite of xml.matchAll(/<testsuite\b[^>]*>/g)) {
      tests += Number(attr(suite[0], 'tests') ?? 0);
      failed += Number(attr(suite[0], 'failures') ?? 0) + Number(attr(suite[0], 'errors') ?? 0);
      skipped += Number(attr(suite[0], 'skipped') ?? 0);
    }
    for (const test of xml.matchAll(/<testcase\b[^>]*name="([^"]+)"[^>]*>[\s\S]*?<(failure|error)\b/g)) {
      failures.push(decodeXml(test[1]));
    }
  }
  return { passed: Math.max(0, tests - failed - skipped), failed, skipped, failures };
}

function attr(tag: string, name: string): string | null {
  return new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
}

function decodeXml(text: string): string {
  return text.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function extractFailures(output: string): string[] {
  return output.split('\n')
    .filter((line) => /\bFAIL\b|✕|×|Error:|AssertionError|failed/i.test(line))
    .slice(0, 30);
}

function extractContextValue(message: string, key: string): string | null {
  return new RegExp(`${key}=([^\\s]+)`).exec(message)?.[1] ?? null;
}

function renderReport(args: { command: string; attempts: TestAttempt[]; parsed: ReturnType<typeof parseTestOutput>; flaky: boolean }): string {
  const last = args.attempts[args.attempts.length - 1];
  return `# Test Result

Command: ${args.command}
Exit code: ${last?.code ?? 'unknown'}
Attempts: ${args.attempts.length}
Flaky retry recovered: ${args.flaky ? 'yes' : 'no'}
Framework: ${args.parsed.framework}
Passed: ${args.parsed.passed ?? 'unknown'}
Failed: ${args.parsed.failed ?? 'unknown'}
Skipped: ${args.parsed.skipped ?? 'unknown'}

## Failures

${args.parsed.failures.length ? args.parsed.failures.map((f) => `- ${f}`).join('\n') : '- none detected'}

## JUnit Files

${args.parsed.junitFiles.length ? args.parsed.junitFiles.map((f) => `- ${f}`).join('\n') : '- none detected'}

## Output

~~~
${last?.output ?? ''}
~~~
`;
}
