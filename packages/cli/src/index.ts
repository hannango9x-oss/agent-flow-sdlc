#!/usr/bin/env node
import * as fs from 'fs';
import * as path from 'path';
import { Command } from 'commander';
import { registerInit } from './commands/init';
import { registerValidate } from './commands/validate';
import { registerList } from './commands/list';
import { registerAgent } from './commands/agent';
import { registerRun } from './commands/run';
import { registerStatus } from './commands/status';
import { registerDoctor } from './commands/doctor';
import { registerStep } from './commands/step';
import { registerTail } from './commands/tail';
import { registerWatch } from './commands/watch';
import { registerSkill } from './commands/skill';
import { registerPipeline } from './commands/pipeline';
import { registerMigrate } from './commands/migrate';
import { registerDashboard } from './commands/dashboard';
import { registerWorker } from './commands/worker';
import { registerTemplate } from './commands/template';
import { registerEpic } from './commands/epic';
import { registerPreset } from './commands/preset';
import { registerIntake } from './commands/intake';

loadDotEnv(process.cwd());

const program = new Command();

program
  .name('agentflow')
  .description('CLI-only agent workflow runner')
  .version('0.1.0')
  .option('-w, --workspace <path>', 'workspace root', process.cwd());

registerInit(program);
registerValidate(program);
registerList(program);
registerSkill(program);
registerAgent(program);
registerPipeline(program);
registerMigrate(program);
registerRun(program);
registerStatus(program);
registerDoctor(program);
registerStep(program);
registerTail(program);
registerWatch(program);
registerDashboard(program);
registerWorker(program);
registerTemplate(program);
registerPreset(program);
registerEpic(program);
registerIntake(program);

program.parseAsync(process.argv).catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

function loadDotEnv(root: string): void {
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) { return; }
  for (const rawLine of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) { continue; }
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!match) { continue; }
    const [, key, rawValue] = match;
    if (process.env[key] !== undefined) { continue; }
    process.env[key] = parseDotEnvValue(rawValue);
  }
}

function parseDotEnvValue(value: string): string {
  const trimmed = value.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}
