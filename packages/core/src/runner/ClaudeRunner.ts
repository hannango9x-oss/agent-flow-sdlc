import { spawn } from 'child_process';
import type { AgentRunner, RunnerContext, RunnerResult } from './types';

export class ClaudeRunner implements AgentRunner {
  constructor(private readonly claudeBin = 'claude') {}

  run(ctx: RunnerContext): Promise<RunnerResult> {
    const args = ['--print', '--append-system-prompt', ctx.systemPrompt, ctx.message || 'Run this step.'];
    const child = spawn(this.claudeBin, args, {
      cwd: ctx.workspaceRoot,
      env: { ...process.env, ...ctx.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let output = '';
    const timer = ctx.timeoutMs
      ? setTimeout(() => {
        output += `\nTimed out after ${ctx.timeoutMs}ms\n`;
        child.kill('SIGTERM');
      }, ctx.timeoutMs)
      : null;
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      output += text;
      process.stdout.write(text);
    });
    child.stderr.on('data', (chunk: Buffer) => process.stderr.write(chunk.toString('utf8')));

    return new Promise((resolve) => {
      child.on('error', (err) => resolve({ success: false, output: `${output}\n${err.message}` }));
      child.on('close', (code) => {
        if (timer) { clearTimeout(timer); }
        resolve({ success: code === 0 && !output.includes('Timed out after'), output, code });
      });
    });
  }
}
