import { spawn } from 'child_process';
import type { AgentRunner, RunnerContext, RunnerResult } from './types';

export class ShellRunner implements AgentRunner {
  run(ctx: RunnerContext): Promise<RunnerResult> {
    if (!ctx.command) {
      return Promise.resolve({ success: false, output: 'Shell runner requires command' });
    }

    const child = spawn(ctx.command, {
      cwd: ctx.workspaceRoot,
      env: { ...process.env, ...ctx.env, AGENTFLOW_MESSAGE: ctx.message, AGENTFLOW_SYSTEM_PROMPT: ctx.systemPrompt },
      shell: true,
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
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      output += text;
      process.stderr.write(text);
    });

    return new Promise((resolve) => {
      child.on('error', (err) => resolve({ success: false, output: `${output}\n${err.message}` }));
      child.on('close', (code) => {
        if (timer) { clearTimeout(timer); }
        resolve({ success: code === 0 && !output.includes('Timed out after'), output, code });
      });
    });
  }
}
