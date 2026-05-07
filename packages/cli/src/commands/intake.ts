import { Command } from 'commander';
import chalk from 'chalk';
import { WorkspaceLoader } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { loadAgentPrompt } from '../runHelpers';
import {
  assertSourceType,
  assertUsageType,
  attachUpload,
  buildOfflineBusinessAnalysis,
  buildContext,
  buildTraceability,
  classifyUpload,
  createUpload,
  diffUpload,
  evaluateReadinessGate,
  knowledgeStatus,
  listUploads,
  prepareEpicFromSource,
  promoteEpicKnowledge,
  readEpicContext,
  statusForEpic,
  updateUpload,
  writeBusinessAnalysisArtifacts,
  type BusinessAnalysisArtifacts,
  type IntakeMetadata,
} from '../intakeStore';

export function registerIntake(program: Command): void {
  const cmd = program.command('intake').description('Ingest business documents and build epic context packs');

  cmd.command('prepare <source>')
    .description('One-command intake: add source, build context, run offline BA, traceability, optional gate/promote')
    .requiredOption('--epic <id>', 'epic id')
    .option('--type <type>', 'document type')
    .option('--usage <usage>', 'usage', 'attach_to_epic')
    .option('--title <title>', 'source title')
    .option('--affected <areas>', 'comma-separated affected business/product areas')
    .option('--source-url <url>', 'canonical source URL when adding a local export')
    .option('--no-analyze', 'skip offline BA analysis')
    .option('--no-trace', 'skip traceability')
    .option('--gate', 'evaluate readiness gate')
    .option('--gate-type <type>', 'business or delivery', 'business')
    .option('--min-score <percent>', 'minimum readiness score', '80')
    .option('--promote', 'promote epic knowledge after prepare')
    .option('--force-promote', 'allow promote even when business readiness gate fails')
    .option('--json', 'raw JSON')
    .action((source: string, opts: PrepareOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      const result = prepareEpicFromSource(root, ws.config, source, {
        title: opts.title,
        sourceType: assertSourceType(opts.type),
        usageType: assertUsageType(opts.usage),
        epicId: opts.epic,
        affectedAreas: parseCsv(opts.affected),
        sourceUrl: opts.sourceUrl,
        analyze: opts.analyze,
        trace: opts.trace,
        gate: opts.gate,
        gateType: parseGateType(opts.gateType),
        minScore: parseMinScore(opts.minScore),
        promote: opts.promote || opts.forcePromote,
        forcePromote: opts.forcePromote,
      });
      if (opts.json) { console.log(JSON.stringify(result, null, 2)); }
      else {
        console.log(`${chalk.bold(opts.epic)} prepared from ${result.upload.id}`);
        for (const file of result.files) {
          console.log(chalk.dim(`- ${file}`));
        }
        if (result.gate) {
          console.log(result.gate.ok ? chalk.green(`gate PASS ${result.gate.score}%`) : chalk.red(`gate FAIL ${result.gate.score}%`));
          for (const blocker of result.gate.blockers) { console.log(chalk.yellow(`blocker: ${blocker}`)); }
        }
      }
      if (result.gate && !result.gate.ok) { process.exit(1); }
    });

  cmd.command('add <source>')
    .description('Upload a local file, URL, or inline requirement text')
    .option('--type <type>', 'document type: jira_ticket, confluence_spec, prd, business_rule, workflow, api_spec, technical_doc, qa_doc, release_doc, legacy_behavior, reference, unknown')
    .option('--usage <usage>', 'usage: new_epic, attach_to_epic, core_business, reference_only')
    .option('--epic <id>', 'attach upload to an epic')
    .option('--title <title>', 'source title')
    .option('--affected <areas>', 'comma-separated affected business/product areas')
    .option('--source-url <url>', 'canonical source URL when adding a local export')
    .option('--json', 'raw JSON')
    .action((source: string, opts: AddOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const upload = createUpload(root, source, {
        title: opts.title,
        sourceType: assertSourceType(opts.type),
        usageType: assertUsageType(opts.usage),
        epicId: opts.epic,
        affectedAreas: parseCsv(opts.affected),
        sourceUrl: opts.sourceUrl,
      });
      if (opts.json) { console.log(JSON.stringify(upload, null, 2)); return; }
      printUpload(upload);
      if (opts.epic) {
        console.log(chalk.dim(`attached:  docs/epics/${opts.epic}/sources.json`));
      }
    });

  cmd.command('classify <uploadId>')
    .description('Classify an uploaded source with deterministic document-type heuristics')
    .option('--json', 'raw JSON')
    .action((uploadId: string, opts: JsonOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const upload = classifyUpload(root, uploadId);
      if (opts.json) { console.log(JSON.stringify(upload, null, 2)); return; }
      printUpload(upload);
    });

  cmd.command('update <uploadId> <source>')
    .description('Re-ingest an uploaded source as a new revision and mark derived context stale')
    .option('--title <title>', 'source title')
    .option('--source-url <url>', 'canonical source URL when updating from a local export')
    .option('--json', 'raw JSON')
    .action((uploadId: string, source: string, opts: UpdateOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const upload = updateUpload(root, uploadId, source, { title: opts.title, sourceUrl: opts.sourceUrl });
      if (opts.json) { console.log(JSON.stringify(upload, null, 2)); return; }
      printUpload(upload);
      console.log(chalk.yellow('context stale: rebuild context, BA analysis, traceability, and readiness gate.'));
    });

  cmd.command('diff <uploadId>')
    .description('Show diff between latest upload source and the previous archived revision')
    .option('--json', 'raw JSON')
    .action((uploadId: string, opts: JsonOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const result = diffUpload(root, uploadId);
      if (opts.json) { console.log(JSON.stringify(result, null, 2)); return; }
      console.log(`${chalk.bold(uploadId)} rev ${result.previousRevision ?? '-'} -> ${result.revision}`);
      if (result.previousFile) { console.log(chalk.dim(`previous: ${result.previousFile}`)); }
      if (result.currentFile) { console.log(chalk.dim(`current:  ${result.currentFile}`)); }
      console.log(result.diff);
    });

  cmd.command('attach <uploadId>')
    .description('Attach an uploaded source to an epic')
    .requiredOption('--epic <id>', 'epic id')
    .option('--json', 'raw JSON')
    .action((uploadId: string, opts: AttachOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const upload = attachUpload(root, uploadId, opts.epic);
      if (opts.json) { console.log(JSON.stringify(upload, null, 2)); return; }
      printUpload(upload);
      console.log(chalk.dim(`attached:  docs/epics/${opts.epic}/sources.json`));
    });

  cmd.command('build-context <epicId>')
    .description('Generate REQUIREMENT, BUSINESS-CONTEXT, OPEN-QUESTIONS, and CONTEXT-PACK files for an epic')
    .option('--json', 'raw JSON')
    .action((epicId: string, opts: JsonOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      const result = buildContext(root, ws.config, epicId);
      if (opts.json) { console.log(JSON.stringify(result, null, 2)); return; }
      console.log(`${chalk.bold(epicId)} context built from ${result.uploadCount} upload(s)`);
      for (const file of result.files) {
        console.log(chalk.dim(`- ${file}`));
      }
    });

  cmd.command('analyze <epicId>')
    .description('Run the Business Analyst layer and write domain/rule/AC/gap/brief artifacts')
    .option('--agent <agentId>', 'agent id to use', 'ba-analyze-context')
    .option('--offline', 'write deterministic draft artifacts without calling a provider')
    .option('--dry-run', 'print prompt without executing')
    .option('--timeout <ms>', 'timeout for provider call in milliseconds')
    .option('--json', 'raw JSON')
    .action(async (epicId: string, opts: AnalyzeOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      buildContext(root, ws.config, epicId);

      if (opts.offline) {
        const files = writeBusinessAnalysisArtifacts(root, ws.config, epicId, buildOfflineBusinessAnalysis(root, ws.config, epicId));
        if (opts.json) { console.log(JSON.stringify({ epicId, mode: 'offline', files }, null, 2)); return; }
        printAnalysisResult(epicId, 'offline', files);
        return;
      }

      const agent = ws.config.agents.find((item) => item.id === opts.agent);
      if (!agent) {
        console.error(chalk.red(`Agent "${opts.agent}" not found. Add ba-analyze-context or run with --offline.`));
        process.exit(1);
      }
      const prompt = loadAgentPrompt(ws, agent);
      const message = buildAnalysisMessage(root, ws.config, epicId);
      const policy = ws.runners.resolvePolicy(agent);

      if (opts.dryRun) {
        console.log(chalk.bold(`Agent: ${agent.id}`));
        console.log(chalk.dim(`runner: ${agent.runner}`));
        console.log(chalk.dim(`provider: ${policy.provider}`));
        console.log(chalk.dim(`model: ${policy.model ?? agent.model ?? 'default'}`));
        console.log(chalk.bold('\nSystem prompt\n'));
        console.log(prompt);
        console.log(chalk.bold('\nMessage\n'));
        console.log(message);
        return;
      }

      const runner = await ws.runners.resolve(agent);
      const env = ws.envResolver.resolveLayered(ws.config.environment, agent.env);
      const result = await runner.run({
        workspaceRoot: root,
        systemPrompt: prompt,
        message,
        env,
        model: policy.model ?? agent.model,
        fallbackModel: policy.fallbackModel,
        timeoutMs: opts.timeout ? Math.max(1, Number(opts.timeout) || 0) : undefined,
      });
      if (!result.success) {
        console.error(chalk.red(result.output));
        process.exit(1);
      }
      const artifacts = parseBusinessAnalysis(result.output);
      const files = writeBusinessAnalysisArtifacts(root, ws.config, epicId, artifacts);
      if (opts.json) { console.log(JSON.stringify({ epicId, mode: 'ai', model: result.model ?? policy.model ?? agent.model, usage: result.usage, files }, null, 2)); return; }
      printAnalysisResult(epicId, `ai:${result.model ?? policy.model ?? agent.model ?? 'model'}`, files);
    });

  cmd.command('trace <epicId>')
    .description('Build requirement traceability matrix and readiness gate for an epic')
    .option('--json', 'raw JSON')
    .action((epicId: string, opts: JsonOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      const result = buildTraceability(root, ws.config, epicId);
      if (opts.json) { console.log(JSON.stringify(result, null, 2)); return; }
      console.log(`${chalk.bold(epicId)} traceability built`);
      console.log(chalk.dim(`readiness: ${result.readiness.score}% (${result.readiness.ready}/${result.readiness.total})`));
      for (const blocker of result.readiness.blockers) {
        console.log(chalk.yellow(`blocker: ${blocker}`));
      }
      for (const file of result.files) {
        console.log(chalk.dim(`- ${file}`));
      }
    });

  cmd.command('gate <epicId>')
    .description('Evaluate readiness gate from traceability before SDLC planning')
    .option('--type <type>', 'business or delivery', 'business')
    .option('--min-score <percent>', 'minimum readiness score', '80')
    .option('--json', 'raw JSON')
    .action((epicId: string, opts: GateOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      const minScore = parseMinScore(opts.minScore);
      const result = evaluateReadinessGate(root, ws.config, epicId, minScore, parseGateType(opts.type));
      if (opts.json) { console.log(JSON.stringify(result, null, 2)); }
      else {
        console.log(`${chalk.bold(epicId)} readiness ${result.ok ? chalk.green('PASS') : chalk.red('FAIL')}`);
        console.log(chalk.dim(`score: ${result.score}% / required ${result.minScore}%`));
        for (const blocker of result.blockers) {
          console.log(chalk.yellow(`blocker: ${blocker}`));
        }
        for (const file of result.traceability.files) {
          console.log(chalk.dim(`- ${file}`));
        }
      }
      if (!result.ok) { process.exit(1); }
    });

  cmd.command('promote <epicId>')
    .description('Promote reviewed epic business artifacts into workspace core business knowledge')
    .option('--force', 'promote even when business readiness gate fails')
    .option('--json', 'raw JSON')
    .action((epicId: string, opts: PromoteOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      const result = promoteEpicKnowledge(root, ws.config, epicId, { force: opts.force });
      if (opts.json) { console.log(JSON.stringify(result, null, 2)); return; }
      console.log(`${chalk.bold(epicId)} promoted to workspace business knowledge`);
      for (const file of result.files) {
        console.log(chalk.dim(`- ${file}`));
      }
    });

  cmd.command('knowledge')
    .description('Show workspace core business knowledge base status')
    .option('--json', 'raw JSON')
    .action((opts: JsonOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const status = knowledgeStatus(root);
      if (opts.json) { console.log(JSON.stringify(status, null, 2)); return; }
      console.log(`${chalk.bold('business knowledge')} ${chalk.dim(status.root)}`);
      for (const file of status.files) {
        console.log(`${file.exists ? chalk.green('ok') : chalk.yellow('missing')} ${file.path}`);
      }
    });

  cmd.command('status <epicId>')
    .description('Show intake sources and generated context files for an epic')
    .option('--json', 'raw JSON')
    .action((epicId: string, opts: JsonOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      const ws = WorkspaceLoader.load(root);
      const status = statusForEpic(root, ws.config, epicId);
      if (opts.json) { console.log(JSON.stringify(status, null, 2)); return; }
      console.log(`${chalk.bold(epicId)} intake status`);
      console.log(status.freshness.stale ? chalk.yellow('context: stale') : chalk.green('context: fresh'));
      for (const reason of status.freshness.reasons) {
        console.log(chalk.yellow(`stale: ${reason}`));
      }
      if (!status.uploads.length) {
        console.log(chalk.dim('No uploads attached.'));
      } else {
        for (const upload of status.uploads) {
          console.log(`${upload.id.padEnd(48)} ${upload.sourceType.padEnd(16)} rev ${String(upload.revision ?? 1).padEnd(3)} ${upload.status} ${chalk.dim(upload.title)}`);
        }
      }
      console.log(chalk.dim('\ncontext files:'));
      for (const file of status.contextFiles) {
        console.log(`${file.exists ? chalk.green('ok') : chalk.yellow('missing')} ${file.path}`);
      }
    });

  cmd.command('list')
    .description('List uploaded business sources')
    .option('--epic <id>', 'filter by epic id')
    .option('--json', 'raw JSON')
    .action((opts: ListOptions, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      let uploads = listUploads(root);
      if (opts.epic) { uploads = uploads.filter((upload) => upload.target?.id === opts.epic); }
      if (opts.json) { console.log(JSON.stringify(uploads, null, 2)); return; }
      if (!uploads.length) {
        console.log(chalk.dim('No uploads found.'));
        return;
      }
      for (const upload of uploads) {
        const target = upload.target ? ` -> ${upload.target.id}` : '';
        console.log(`${upload.id.padEnd(48)} ${upload.sourceType.padEnd(16)} ${upload.status}${target} ${chalk.dim(upload.title)}`);
      }
    });
}

interface AddOptions extends JsonOptions {
  type?: string;
  usage?: string;
  epic?: string;
  title?: string;
  affected?: string;
  sourceUrl?: string;
}

interface PrepareOptions extends AddOptions {
  analyze?: boolean;
  trace?: boolean;
  gate?: boolean;
  gateType?: string;
  minScore?: string;
  promote?: boolean;
  forcePromote?: boolean;
}

interface AttachOptions extends JsonOptions {
  epic: string;
}

interface UpdateOptions extends JsonOptions {
  title?: string;
  sourceUrl?: string;
}

interface ListOptions extends JsonOptions {
  epic?: string;
}

interface AnalyzeOptions extends JsonOptions {
  agent: string;
  offline?: boolean;
  dryRun?: boolean;
  timeout?: string;
}

interface GateOptions extends JsonOptions {
  type?: string;
  minScore?: string;
}

interface PromoteOptions extends JsonOptions {
  force?: boolean;
}

interface JsonOptions {
  json?: boolean;
}

function printUpload(upload: IntakeMetadata): void {
  console.log(`${chalk.bold(upload.id)} ${chalk.green(upload.status)}`);
  console.log(chalk.dim('title:     ') + upload.title);
  console.log(chalk.dim('type:      ') + `${upload.sourceType} (${upload.confidence})`);
  console.log(chalk.dim('usage:     ') + upload.usageType);
  if (upload.target) { console.log(chalk.dim('target:    ') + `${upload.target.type}:${upload.target.id}`); }
  if (upload.affectedAreas.length) { console.log(chalk.dim('areas:     ') + upload.affectedAreas.join(', ')); }
  console.log(chalk.dim('metadata:  ') + upload.files.metadata);
  if (upload.files.original) { console.log(chalk.dim('original:  ') + upload.files.original); }
  if (upload.files.extracted) { console.log(chalk.dim('extracted: ') + upload.files.extracted); }
}

function parseCsv(value: string | undefined): string[] {
  if (!value) { return []; }
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

function parseGateType(value: string | undefined): 'business' | 'delivery' {
  if (!value || value === 'business') { return 'business'; }
  if (value === 'delivery') { return 'delivery'; }
  throw new Error(`Invalid gate type "${value}". Allowed: business, delivery`);
}

function parseMinScore(value: string | undefined): number {
  const parsed = value === undefined ? 80 : Number(value);
  return Math.max(0, Math.min(100, Number.isFinite(parsed) ? parsed : 80));
}

function buildAnalysisMessage(root: string, config: Parameters<typeof readEpicContext>[1], epicId: string): string {
  const context = readEpicContext(root, config, epicId);
  return [
    `epic=${epicId}`,
    '',
    'Return strict JSON only. Do not wrap it in markdown fences.',
    'Required JSON shape:',
    '{"domainModel":"markdown","businessRules":"markdown","acceptanceCriteria":"markdown","gapAnalysis":"markdown","implementationBrief":"markdown"}',
    '',
    'Write each value as complete Markdown for the target artifact.',
    '',
    'Target artifact files:',
    `- domainModel -> docs/epics/${epicId}/DOMAIN-MODEL.md`,
    `- businessRules -> docs/epics/${epicId}/BUSINESS-RULES.md`,
    `- acceptanceCriteria -> docs/epics/${epicId}/ACCEPTANCE-CRITERIA.md`,
    `- gapAnalysis -> docs/epics/${epicId}/GAP-ANALYSIS.md`,
    `- implementationBrief -> docs/epics/${epicId}/IMPLEMENTATION-BRIEF.md`,
    '',
    '## REQUIREMENT.md',
    truncate(context.requirement),
    '',
    '## BUSINESS-CONTEXT.md',
    truncate(context.businessContext),
    '',
    '## OPEN-QUESTIONS.md',
    truncate(context.openQuestions),
    '',
    '## CONTEXT-PACK.md',
    truncate(context.contextPack),
    '',
    '## sources.json',
    truncate(context.sources),
  ].join('\n');
}

function parseBusinessAnalysis(output: string): BusinessAnalysisArtifacts {
  const parsed = safeJson(output) ?? safeJson(extractJsonFence(output));
  if (!parsed) {
    throw new Error('BA analysis did not return valid JSON. Re-run with --dry-run to inspect the prompt or use --offline.');
  }
  return {
    domainModel: requiredString(parsed, 'domainModel'),
    businessRules: requiredString(parsed, 'businessRules'),
    acceptanceCriteria: requiredString(parsed, 'acceptanceCriteria'),
    gapAnalysis: requiredString(parsed, 'gapAnalysis'),
    implementationBrief: requiredString(parsed, 'implementationBrief'),
  };
}

function safeJson(value: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function extractJsonFence(value: string): string {
  const match = value.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return match?.[1]?.trim() ?? value;
}

function requiredString(parsed: Record<string, unknown>, key: keyof BusinessAnalysisArtifacts): string {
  const value = parsed[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`BA analysis JSON is missing "${key}".`);
  }
  return value;
}

function truncate(value: string): string {
  const max = 12000;
  return value.length > max ? `${value.slice(0, max)}\n\n[truncated]` : value || '_missing_';
}

function printAnalysisResult(epicId: string, mode: string, files: string[]): void {
  console.log(`${chalk.bold(epicId)} BA analysis written (${mode})`);
  for (const file of files) {
    console.log(chalk.dim(`- ${file}`));
  }
}
