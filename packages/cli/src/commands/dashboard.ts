import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { URL } from 'url';
import { Command } from 'commander';
import chalk from 'chalk';
import {
  approveStep,
  rejectStep,
  rerunStep,
  RUN_ID_PATTERN,
  RunStateStore,
  startRun,
  validateWorkspace,
  WorkspaceLoader,
} from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { buildExecOptions, execRunOnceLocked } from './run';
import { updateYaml } from '../yamlIO';
import { PIPELINE_TEMPLATES } from '../templates';
import { listEpics } from '../epicsList';
import { applyPipelineTemplate } from '../services/templateService';
import { saveRunAndSyncEpic, syncRunEpic } from '../services/runPersistence';
import {
  assertSourceType,
  assertUsageType,
  attachUpload,
  buildContext,
  buildOfflineBusinessAnalysis,
  buildTraceability,
  classifyUpload,
  createUpload,
  diffUpload,
  evaluateReadinessGate,
  knowledgeStatus,
  listUploads,
  prepareEpicFromSource,
  promoteEpicKnowledge,
  statusForEpic,
  updateUpload,
  writeBusinessAnalysisArtifacts,
} from '../intakeStore';

interface JsonResponse {
  status?: number;
  body: unknown;
}

export function registerDashboard(program: Command): void {
  program
    .command('dashboard')
    .description('Start a local dashboard')
    .option('--host <host>', 'host', '127.0.0.1')
    .option('--port <port>', 'port', '8787')
    .action((opts: { host: string; port: string }, cmd: Command) => {
      const root = resolveWorkspaceRoot(cmd);
      const host = opts.host || '127.0.0.1';
      const port = Number(opts.port) || 8787;

      const server = http.createServer((req, res) => {
        handleRequest(root, req, res).catch((err) => {
          sendJson(res, {
            status: 500,
            body: { error: err instanceof Error ? err.message : String(err) },
          });
        });
      });

      server.listen(port, host, () => {
        const url = `http://${host}:${port}`;
        console.log(chalk.green(`AgentFlow dashboard running at ${url}`));
        console.log(chalk.dim(`workspace: ${root}`));
      });
    });
}

async function handleRequest(root: string, req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (req.method !== 'GET' && req.method !== 'POST') {
    sendJson(res, { status: 405, body: { error: 'method not allowed' } });
    return;
  }

  if (url.pathname === '/') {
    sendHtml(res, renderHtml());
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/workspace') {
    sendJson(res, getWorkspace(root));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/runs') {
    sendJson(res, { body: RunStateStore.list(root) });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/epics') {
    sendJson(res, getEpics(root));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/intake/uploads') {
    sendJson(res, getIntakeUploads(root, url.searchParams.get('epic') ?? undefined));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/intake/status') {
    sendJson(res, getIntakeStatus(root, url.searchParams.get('epic') ?? ''));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/intake/artifact') {
    sendJson(res, getIntakeArtifactContent(root, url.searchParams.get('epic') ?? '', url.searchParams.get('file') ?? ''));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/add') {
    sendJson(res, addIntakeAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/prepare') {
    sendJson(res, prepareIntakeAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/classify') {
    sendJson(res, classifyIntakeAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/update') {
    sendJson(res, updateIntakeAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/diff') {
    sendJson(res, diffIntakeAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/attach') {
    sendJson(res, attachIntakeAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/build-context') {
    sendJson(res, buildIntakeContextAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/analyze') {
    sendJson(res, analyzeIntakeAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/trace') {
    sendJson(res, traceIntakeAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/gate') {
    sendJson(res, gateIntakeAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/intake/promote') {
    sendJson(res, promoteIntakeAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/intake/knowledge') {
    sendJson(res, { body: knowledgeStatus(root) });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/config') {
    sendJson(res, getConfig(root));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/config/validate') {
    sendJson(res, validateConfig(await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/config/save') {
    sendJson(res, saveConfig(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/templates') {
    sendJson(res, { body: PIPELINE_TEMPLATES.map(({ id, description }) => ({ id, description })) });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/templates/apply') {
    sendJson(res, applyTemplateAction(root, await readJsonBody(req)));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/runs/start') {
    sendJson(res, await startRunAction(root, await readJsonBody(req)));
    return;
  }
  if (url.pathname.startsWith('/api/runs/')) {
    const [, , , runId, sub, tail] = url.pathname.split('/');
    if (!runId) {
      sendJson(res, { status: 400, body: { error: 'missing run id' } });
      return;
    }
    if (req.method === 'GET' && sub === 'logs' && tail) {
      sendJson(res, getRunLogContent(root, runId, tail));
      return;
    }
    if (req.method === 'GET' && sub === 'logs') {
      sendJson(res, getRunLogs(root, runId));
      return;
    }
    if (req.method === 'GET' && sub === 'artifacts' && tail === 'content') {
      sendJson(res, getArtifactContent(root, runId, url.searchParams.get('path') ?? ''));
      return;
    }
    if (req.method === 'GET' && sub === 'artifacts' && tail === 'download') {
      sendArtifactDownload(root, res, runId, url.searchParams.get('path') ?? '');
      return;
    }
    if (req.method === 'GET' && sub === 'artifacts' && tail === 'diff') {
      sendJson(res, getArtifactDiff(root, runId, url.searchParams.get('path') ?? ''));
      return;
    }
    if (req.method === 'GET' && sub === 'artifacts') {
      sendJson(res, getRunArtifacts(root, runId));
      return;
    }
    if (req.method === 'POST' && sub === 'approve') {
      sendJson(res, approveRunAction(root, runId));
      return;
    }
    if (req.method === 'POST' && sub === 'reject') {
      sendJson(res, rejectRunAction(root, runId, await readJsonBody(req)));
      return;
    }
    if (req.method === 'POST' && sub === 'rerun') {
      sendJson(res, rerunRunAction(root, runId, await readJsonBody(req)));
      return;
    }
    if (req.method === 'POST' && sub === 'exec') {
      sendJson(res, await execRunAction(root, runId, await readJsonBody(req)));
      return;
    }
    if (req.method === 'POST' && sub === 'delete') {
      sendJson(res, deleteRunAction(root, runId));
      return;
    }
    const state = req.method === 'GET' ? RunStateStore.load(root, decodeURIComponent(runId)) : null;
    sendJson(res, state ? { body: state } : { status: 404, body: { error: 'run not found' } });
    return;
  }

  sendJson(res, { status: 404, body: { error: 'not found' } });
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) { return {}; }
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON body must be an object');
  }
  return parsed as Record<string, unknown>;
}

async function startRunAction(root: string, body: Record<string, unknown>): Promise<JsonResponse> {
  const pipelineId = typeof body.pipelineId === 'string' ? body.pipelineId : '';
  if (!pipelineId) { return { status: 400, body: { error: 'pipelineId is required' } }; }
  const ws = WorkspaceLoader.load(root);
  const pipeline = ws.config.pipelines.find((p) => p.id === pipelineId);
  if (!pipeline) { return { status: 404, body: { error: 'pipeline not found' } }; }
  const runId = typeof body.runId === 'string' && body.runId.trim()
    ? body.runId.trim()
    : `${pipelineId}-${Date.now()}`;
  if (!RUN_ID_PATTERN.test(runId)) {
    return { status: 400, body: { error: `invalid run id: ${runId}` } };
  }
  if (RunStateStore.load(root, runId)) { return { status: 409, body: { error: 'run already exists' } }; }
  const context = body.context && typeof body.context === 'object' && !Array.isArray(body.context)
    ? Object.fromEntries(Object.entries(body.context as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
    : {};
  const state = startRun({ runId, pipeline, context });
  saveRunAndSyncEpic(root, state);
  return { body: state };
}

function approveRunAction(root: string, runIdRaw: string): JsonResponse {
  const runId = decodeURIComponent(runIdRaw);
  const state = RunStateStore.withRunLock(root, runId, () => {
    const current = RunStateStore.load(root, runId);
    if (!current) { throw new Error('run not found'); }
    const pipeline = WorkspaceLoader.load(root).config.pipelines.find((p) => p.id === current.pipelineId);
    if (!pipeline) { throw new Error('pipeline not found'); }
    const next = approveStep({ state: current, pipeline });
    saveRunAndSyncEpic(root, next);
    return next;
  });
  return { body: state };
}

function rejectRunAction(root: string, runIdRaw: string, body: Record<string, unknown>): JsonResponse {
  const runId = decodeURIComponent(runIdRaw);
  const reason = typeof body.reason === 'string' ? body.reason : '';
  const state = RunStateStore.withRunLock(root, runId, () => {
    const current = RunStateStore.load(root, runId);
    if (!current) { throw new Error('run not found'); }
    const next = rejectStep({ state: current, reason });
    saveRunAndSyncEpic(root, next);
    return next;
  });
  return { body: state };
}

function rerunRunAction(root: string, runIdRaw: string, body: Record<string, unknown>): JsonResponse {
  const runId = decodeURIComponent(runIdRaw);
  const feedback = typeof body.feedback === 'string' ? body.feedback : undefined;
  const state = RunStateStore.withRunLock(root, runId, () => {
    const current = RunStateStore.load(root, runId);
    if (!current) { throw new Error('run not found'); }
    const next = rerunStep({ state: current, feedback });
    saveRunAndSyncEpic(root, next);
    return next;
  });
  return { body: state };
}

async function execRunAction(root: string, runIdRaw: string, body: Record<string, unknown>): Promise<JsonResponse> {
  const runId = decodeURIComponent(runIdRaw);
  await RunStateStore.withRunLockAsync(root, runId, () =>
    execRunOnceLocked(root, runId, buildExecOptions(root, runId, {
      autoApprove: body.autoApprove === true,
      retries: typeof body.retries === 'number' ? String(body.retries) : undefined,
      timeout: typeof body.timeout === 'number' ? String(body.timeout) : undefined,
    })),
  );
  const state = RunStateStore.load(root, runId);
  if (state) { syncRunEpic(root, state); }
  return state ? { body: state } : { status: 404, body: { error: 'run not found' } };
}

function deleteRunAction(root: string, runIdRaw: string): JsonResponse {
  const runId = decodeURIComponent(runIdRaw);
  RunStateStore.withRunLock(root, runId, () => {
    if (!RunStateStore.load(root, runId)) { throw new Error('run not found'); }
    RunStateStore.delete(root, runId);
  });
  return { body: { ok: true } };
}

function getWorkspace(root: string): JsonResponse {
  try {
    const ws = WorkspaceLoader.load(root);
    return {
      body: {
        root,
        name: ws.config.name,
        version: ws.config.version,
        agents: ws.config.agents,
        skills: ws.config.skills,
        providers: ws.config.providers,
        model_routing: ws.config.model_routing,
        slash_commands: ws.config.slash_commands,
        state: ws.config.state,
        sidebar: ws.config.sidebar,
        pipelines: ws.config.pipelines,
      },
    };
  } catch (err) {
    return { status: 404, body: { root, error: err instanceof Error ? err.message : String(err) } };
  }
}

function getEpics(root: string): JsonResponse {
  try {
    return { body: listEpics(root, WorkspaceLoader.load(root).config) };
  } catch (err) {
    return { status: 404, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function getIntakeUploads(root: string, epicId?: string): JsonResponse {
  try {
    const uploads = listUploads(root).filter((upload) => !epicId || upload.target?.id === epicId);
    return { body: uploads };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function getIntakeStatus(root: string, epicId: string): JsonResponse {
  if (!epicId) { return { status: 400, body: { error: 'epic is required' } }; }
  try {
    return { body: statusForEpic(root, WorkspaceLoader.load(root).config, epicId) };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function getIntakeArtifactContent(root: string, epicId: string, fileName: string): JsonResponse {
  if (!epicId) { return { status: 400, body: { error: 'epic is required' } }; }
  const safeName = path.basename(fileName);
  if (!safeName) { return { status: 400, body: { error: 'file is required' } }; }
  try {
    const status = statusForEpic(root, WorkspaceLoader.load(root).config, epicId);
    const item = status.contextFiles.find((file) => file.name === safeName);
    if (!item) { return { status: 404, body: { error: 'artifact is not tracked for this epic' } }; }
    const abs = path.resolve(root, item.path);
    if (!abs.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(abs)) {
      return { status: 404, body: { error: 'artifact not found', path: item.path } };
    }
    if (!isReadableArtifact(abs)) {
      return { status: 415, body: { error: 'artifact preview supports .md, .txt, and .json files only', path: item.path } };
    }
    const stat = fs.statSync(abs);
    if (stat.size > 1024 * 1024) {
      return { status: 413, body: { error: 'artifact is larger than 1MB', size: stat.size } };
    }
    const text = fs.readFileSync(abs, 'utf8');
    return {
      body: {
        epicId,
        name: safeName,
        path: item.path,
        absPath: abs,
        exists: item.exists,
        size: stat.size,
        kind: artifactKind(abs),
        text,
        parsed: artifactKind(abs) === 'json' ? safeJson(text) : null,
      },
    };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function addIntakeAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const source = stringBody(body, 'sourceText') || stringBody(body, 'sourcePath') || stringBody(body, 'sourceUrl');
    if (!source) { return { status: 400, body: { error: 'sourceText, sourcePath, or sourceUrl is required' } }; }
    const upload = createUpload(root, source, {
      title: stringBody(body, 'title') || undefined,
      sourceType: assertSourceType(stringBody(body, 'type') || undefined),
      usageType: assertUsageType(stringBody(body, 'usage') || undefined),
      epicId: stringBody(body, 'epic') || undefined,
      affectedAreas: csvBody(body, 'affected'),
      sourceUrl: stringBody(body, 'sourceUrl') || undefined,
    });
    return { body: upload };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function prepareIntakeAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const epic = stringBody(body, 'epic');
    const source = stringBody(body, 'sourceText') || stringBody(body, 'sourcePath') || stringBody(body, 'sourceUrl');
    if (!epic || !source) { return { status: 400, body: { error: 'epic and sourceText/sourcePath/sourceUrl are required' } }; }
    const result = prepareEpicFromSource(root, WorkspaceLoader.load(root).config, source, {
      title: stringBody(body, 'title') || undefined,
      sourceType: assertSourceType(stringBody(body, 'type') || undefined),
      usageType: assertUsageType(stringBody(body, 'usage') || 'attach_to_epic'),
      epicId: epic,
      affectedAreas: csvBody(body, 'affected'),
      sourceUrl: stringBody(body, 'sourceUrl') || undefined,
      analyze: body.analyze !== false,
      trace: body.trace !== false,
      gate: body.gate === true,
      gateType: stringBody(body, 'gateType') === 'delivery' ? 'delivery' : 'business',
      minScore: parseMinScoreBody(body),
      promote: body.promote === true,
      forcePromote: body.forcePromote === true,
    });
    return { status: result.gate && !result.gate.ok ? 422 : 200, body: result };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function classifyIntakeAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const uploadId = stringBody(body, 'uploadId');
    if (!uploadId) { return { status: 400, body: { error: 'uploadId is required' } }; }
    return { body: classifyUpload(root, uploadId) };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function updateIntakeAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const uploadId = stringBody(body, 'uploadId');
    const source = stringBody(body, 'sourceText') || stringBody(body, 'sourcePath') || stringBody(body, 'sourceUrl');
    if (!uploadId || !source) { return { status: 400, body: { error: 'uploadId and sourceText/sourcePath/sourceUrl are required' } }; }
    return {
      body: updateUpload(root, uploadId, source, {
        title: stringBody(body, 'title') || undefined,
        sourceUrl: stringBody(body, 'sourceUrl') || undefined,
      }),
    };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function diffIntakeAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const uploadId = stringBody(body, 'uploadId');
    if (!uploadId) { return { status: 400, body: { error: 'uploadId is required' } }; }
    return { body: diffUpload(root, uploadId) };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function attachIntakeAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const uploadId = stringBody(body, 'uploadId');
    const epic = stringBody(body, 'epic');
    if (!uploadId || !epic) { return { status: 400, body: { error: 'uploadId and epic are required' } }; }
    return { body: attachUpload(root, uploadId, epic) };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function buildIntakeContextAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const epic = stringBody(body, 'epic');
    if (!epic) { return { status: 400, body: { error: 'epic is required' } }; }
    return { body: buildContext(root, WorkspaceLoader.load(root).config, epic) };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function analyzeIntakeAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const epic = stringBody(body, 'epic');
    if (!epic) { return { status: 400, body: { error: 'epic is required' } }; }
    const ws = WorkspaceLoader.load(root);
    buildContext(root, ws.config, epic);
    const files = writeBusinessAnalysisArtifacts(root, ws.config, epic, buildOfflineBusinessAnalysis(root, ws.config, epic));
    return { body: { epicId: epic, mode: 'offline', files } };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function traceIntakeAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const epic = stringBody(body, 'epic');
    if (!epic) { return { status: 400, body: { error: 'epic is required' } }; }
    const ws = WorkspaceLoader.load(root);
    return { body: buildTraceability(root, ws.config, epic) };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function gateIntakeAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const epic = stringBody(body, 'epic');
    if (!epic) { return { status: 400, body: { error: 'epic is required' } }; }
    const minScore = parseMinScoreBody(body);
    const type = stringBody(body, 'type') === 'delivery' ? 'delivery' : 'business';
    const result = evaluateReadinessGate(root, WorkspaceLoader.load(root).config, epic, minScore, type);
    return { status: result.ok ? 200 : 422, body: result };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function promoteIntakeAction(root: string, body: Record<string, unknown>): JsonResponse {
  try {
    const epic = stringBody(body, 'epic');
    if (!epic) { return { status: 400, body: { error: 'epic is required' } }; }
    return { body: promoteEpicKnowledge(root, WorkspaceLoader.load(root).config, epic, { force: body.force === true }) };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function stringBody(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === 'string' ? value.trim() : '';
}

function csvBody(body: Record<string, unknown>, key: string): string[] {
  const value = body[key];
  if (Array.isArray(value)) { return value.map(String).map((item) => item.trim()).filter(Boolean); }
  if (typeof value !== 'string') { return []; }
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

function getConfig(root: string): JsonResponse {
  try {
    const ws = WorkspaceLoader.load(root);
    return {
      body: {
        version: ws.config.version,
        name: ws.config.name,
        skills: ws.config.skills,
        agents: ws.config.agents,
        environment: ws.config.environment,
        providers: ws.config.providers,
        model_routing: ws.config.model_routing,
        slash_commands: ws.config.slash_commands,
        state: ws.config.state,
        sidebar: ws.config.sidebar,
        pipelines: ws.config.pipelines,
      },
    };
  } catch (err) {
    return { status: 404, body: { error: err instanceof Error ? err.message : String(err) } };
  }
}

function validateConfig(body: Record<string, unknown>): JsonResponse {
  try {
    const config = extractConfig(body);
    validateWorkspace(config, '.agentflow/workspace.yaml');
    return { body: { ok: true } };
  } catch (err) {
    return { status: 400, body: { ok: false, error: err instanceof Error ? err.message : String(err) } };
  }
}

function saveConfig(root: string, body: Record<string, unknown>): JsonResponse {
  const config = extractConfig(body);
  try {
    validateWorkspace(config, '.agentflow/workspace.yaml');
    const saved = updateYaml(root, (doc) => {
      doc.version = config.version;
      doc.name = config.name;
      doc.skills = config.skills;
      doc.agents = config.agents;
      doc.environment = config.environment;
      doc.providers = config.providers;
      doc.model_routing = config.model_routing;
      doc.slash_commands = config.slash_commands;
      doc.state = config.state;
      doc.sidebar = config.sidebar;
      doc.pipelines = config.pipelines;
      validateWorkspace(doc, '.agentflow/workspace.yaml');
    });
    return { body: { ok: true, config: saved } };
  } catch (err) {
    return { status: 400, body: { ok: false, error: err instanceof Error ? err.message : String(err) } };
  }
}

function parseMinScoreBody(body: Record<string, unknown>): number {
  const raw = typeof body.minScore === 'number' ? body.minScore : Number(stringBody(body, 'minScore') || '80');
  return Math.max(0, Math.min(100, Number.isFinite(raw) ? raw : 80));
}

function extractConfig(body: Record<string, unknown>): Record<string, unknown> {
  const source = body.config && typeof body.config === 'object' && !Array.isArray(body.config)
    ? body.config as Record<string, unknown>
    : body;
  return {
    version: typeof source.version === 'string' ? source.version : '1',
    name: typeof source.name === 'string' ? source.name : 'AgentFlow Workspace',
    skills: Array.isArray(source.skills) ? source.skills : [],
    agents: Array.isArray(source.agents) ? source.agents : [],
    environment: source.environment && typeof source.environment === 'object' && !Array.isArray(source.environment)
      ? source.environment
      : {},
    providers: source.providers && typeof source.providers === 'object' && !Array.isArray(source.providers)
      ? source.providers
      : {},
    model_routing: source.model_routing && typeof source.model_routing === 'object' && !Array.isArray(source.model_routing)
      ? source.model_routing
      : {},
    slash_commands: Array.isArray(source.slash_commands) ? source.slash_commands : [],
    state: source.state && typeof source.state === 'object' && !Array.isArray(source.state) ? source.state : undefined,
    sidebar: source.sidebar && typeof source.sidebar === 'object' && !Array.isArray(source.sidebar) ? source.sidebar : undefined,
    pipelines: Array.isArray(source.pipelines) ? source.pipelines : [],
  };
}

function applyTemplateAction(root: string, body: Record<string, unknown>): JsonResponse {
  const id = typeof body.id === 'string' ? body.id : '';
  const force = body.force === true;
  try {
    const saved = applyPipelineTemplate(root, id, { force });
    return { body: { ok: true, config: saved } };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { status: message.includes('not found') ? 404 : 400, body: { error: message } };
  }
}

function getRunLogs(root: string, runId: string): JsonResponse {
  const safe = decodeURIComponent(runId).replace(/[^A-Za-z0-9._-]/g, '_');
  const dir = path.join(root, '.agentflow', 'logs', safe);
  if (!fs.existsSync(dir)) { return { body: [] }; }
  const logs = fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()
    .slice(0, 50)
    .map((file) => {
      try {
        return { file, entry: JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) };
      } catch {
        return { file, entry: { error: 'failed to parse log' } };
      }
    });
  return { body: logs };
}

function getRunLogContent(root: string, runId: string, fileRaw: string): JsonResponse {
  const safeRun = decodeURIComponent(runId).replace(/[^A-Za-z0-9._-]/g, '_');
  const file = path.basename(decodeURIComponent(fileRaw));
  const full = path.join(root, '.agentflow', 'logs', safeRun, file);
  if (!full.startsWith(path.join(root, '.agentflow', 'logs', safeRun)) || !fs.existsSync(full)) {
    return { status: 404, body: { error: 'log not found' } };
  }
  return { body: { file, text: fs.readFileSync(full, 'utf8') } };
}

function getRunArtifacts(root: string, runId: string): JsonResponse {
  const state = RunStateStore.load(root, decodeURIComponent(runId));
  if (!state) { return { status: 404, body: { error: 'run not found' } }; }
  const artifacts = state.steps.flatMap((step) =>
    step.artifactsProduced.map((rel) => {
      const abs = path.isAbsolute(rel) ? rel : path.join(root, rel);
      const exists = fs.existsSync(abs);
      return {
        stepIdx: step.stepIdx,
        agent: step.agent,
        revision: step.revision,
        path: rel,
        absPath: abs,
        exists,
        size: exists ? fs.statSync(abs).size : 0,
        readable: exists && isReadableArtifact(abs),
        warning: exists ? null : `Missing artifact at ${abs}`,
      };
    }),
  );
  return { body: artifacts };
}

function getArtifactContent(root: string, runId: string, relPath: string): JsonResponse {
  const allowed = resolveAllowedArtifact(root, runId, relPath);
  if (!('abs' in allowed)) { return allowed; }
  if (!isReadableArtifact(allowed.abs)) {
    return { status: 415, body: { error: 'artifact preview supports .md, .txt, and .json files only', path: relPath } };
  }
  const stat = fs.statSync(allowed.abs);
  if (stat.size > 1024 * 1024) {
    return { status: 413, body: { error: 'artifact is larger than 1MB', size: stat.size } };
  }
  const text = fs.readFileSync(allowed.abs, 'utf8');
  return {
    body: {
      path: relPath,
      absPath: allowed.abs,
      size: stat.size,
      kind: artifactKind(allowed.abs),
      text,
      parsed: artifactKind(allowed.abs) === 'json' ? safeJson(text) : null,
    },
  };
}

function sendArtifactDownload(root: string, res: http.ServerResponse, runId: string, relPath: string): void {
  const allowed = resolveAllowedArtifact(root, runId, relPath);
  if (!('abs' in allowed)) {
    sendJson(res, allowed);
    return;
  }
  res.writeHead(200, {
    'Content-Type': contentTypeFor(allowed.abs),
    'Content-Disposition': `attachment; filename="${path.basename(allowed.abs).replace(/"/g, '')}"`,
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(allowed.abs).pipe(res);
}

function getArtifactDiff(root: string, runId: string, relPath: string): JsonResponse {
  const state = RunStateStore.load(root, decodeURIComponent(runId));
  if (!state) { return { status: 404, body: { error: 'run not found' } }; }
  const revisions = state.steps
    .filter((step) => step.artifactsProduced.includes(relPath))
    .map((step) => ({ stepIdx: step.stepIdx, agent: step.agent, revision: step.revision }))
    .sort((a, b) => a.revision - b.revision);
  const snapshots = revisions
    .map((rev) => ({ ...rev, file: artifactSnapshotPath(root, state.runId, rev.stepIdx, rev.revision, relPath) }))
    .filter((rev) => fs.existsSync(rev.file) && isReadableArtifact(rev.file));
  if (snapshots.length < 2) {
    return {
      body: {
        path: relPath,
        available: revisions,
        diff: '',
        warning: 'No previous readable artifact snapshot is available for this path. New executions snapshot .md/.txt/.json artifacts for future diffs.',
      },
    };
  }
  const previous = snapshots[snapshots.length - 2];
  const current = snapshots[snapshots.length - 1];
  const before = fs.readFileSync(previous.file, 'utf8');
  const after = fs.readFileSync(current.file, 'utf8');
  return {
    body: {
      path: relPath,
      available: revisions,
      from: previous,
      to: current,
      diff: simpleLineDiff(before, after),
    },
  };
}

function artifactSnapshotPath(root: string, runId: string, stepIdx: number, revision: number, relPath: string): string {
  return path.join(root, '.agentflow', 'artifacts', runId, String(stepIdx), `rev-${revision}`, safeArtifactSnapshotRel(relPath));
}

function safeArtifactSnapshotRel(rel: string): string {
  const input = path.isAbsolute(rel) ? rel.replace(/^([/\\])+/, '') : rel;
  return input.split(/[\\/]+/).filter((part) => part && part !== '.' && part !== '..').join(path.sep);
}

function resolveAllowedArtifact(root: string, runId: string, relPath: string): { abs: string } | JsonResponse {
  const state = RunStateStore.load(root, decodeURIComponent(runId));
  if (!state) { return { status: 404, body: { error: 'run not found' } }; }
  const allowed = new Set(state.steps.flatMap((step) => step.artifactsProduced));
  if (!allowed.has(relPath)) { return { status: 403, body: { error: 'artifact is not recorded on this run' } }; }
  const abs = path.isAbsolute(relPath) ? relPath : path.resolve(root, relPath);
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!path.isAbsolute(relPath) && !abs.startsWith(rootWithSep)) {
    return { status: 403, body: { error: 'artifact path escapes workspace', path: relPath } };
  }
  if (!fs.existsSync(abs)) {
    return { status: 404, body: { error: `artifact missing at ${abs}`, path: relPath, absPath: abs } };
  }
  return { abs };
}

function isReadableArtifact(file: string): boolean {
  return ['.md', '.markdown', '.txt', '.json'].includes(path.extname(file).toLowerCase());
}

function artifactKind(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.md' || ext === '.markdown') { return 'markdown'; }
  if (ext === '.json') { return 'json'; }
  return 'text';
}

function contentTypeFor(file: string): string {
  switch (artifactKind(file)) {
    case 'markdown': return 'text/markdown; charset=utf-8';
    case 'json': return 'application/json; charset=utf-8';
    default: return 'text/plain; charset=utf-8';
  }
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

function simpleLineDiff(before: string, after: string): string {
  const a = before.split('\n');
  const b = after.split('\n');
  const max = Math.max(a.length, b.length);
  const out: string[] = [];
  for (let i = 0; i < max; i++) {
    if (a[i] === b[i]) {
      out.push(`  ${a[i] ?? ''}`);
    } else {
      if (a[i] !== undefined) { out.push(`- ${a[i]}`); }
      if (b[i] !== undefined) { out.push(`+ ${b[i]}`); }
    }
  }
  return out.join('\n');
}

function sendJson(res: http.ServerResponse, result: JsonResponse): void {
  const status = result.status ?? 200;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(result.body, null, 2));
}

function sendHtml(res: http.ServerResponse, html: string): void {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(html);
}

function renderHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>AgentFlow Dashboard</title>
<style>
:root {
  color-scheme: light;
  --bg: #f6f7f9;
  --surface: #ffffff;
  --surface-soft: #f9fafb;
  --text: #172033;
  --muted: #667085;
  --line: #d8dee8;
  --line-soft: #e8edf3;
  --blue: #2563eb;
  --blue-soft: #eff6ff;
  --green: #16803c;
  --green-soft: #ecfdf3;
  --amber: #b45309;
  --amber-soft: #fffbeb;
  --red: #c2410c;
  --red-soft: #fff1f2;
  --shadow: 0 1px 2px rgba(16, 24, 40, 0.06);
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font-size: 14px; line-height: 1.45; }
header {
  height: 64px;
  padding: 0 24px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
  display: flex;
  gap: 16px;
  align-items: center;
  position: sticky;
  top: 0;
  z-index: 2;
}
h1 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: 0; }
h2 { margin: 0 0 6px; font-size: 20px; letter-spacing: 0; }
h3 { margin: 18px 0 8px; font-size: 13px; font-weight: 700; letter-spacing: 0; color: var(--muted); text-transform: uppercase; }
strong { font-weight: 700; }
main { display: grid; grid-template-columns: minmax(300px, 380px) minmax(0, 1fr); min-height: calc(100vh - 64px); }
aside { border-right: 1px solid var(--line); background: var(--surface); padding: 16px; overflow: auto; }
section { padding: 24px; overflow: auto; }
button {
  width: 100%;
  text-align: left;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text);
  border-radius: 8px;
  padding: 9px 11px;
  margin-bottom: 8px;
  cursor: pointer;
  font-weight: 600;
  transition: background 120ms ease, border-color 120ms ease, color 120ms ease, box-shadow 120ms ease;
}
button:hover { background: var(--surface-soft); border-color: #b9c3d3; }
button.active { background: var(--blue-soft); border-color: #93c5fd; color: #1d4ed8; }
button.inline { width: auto; margin: 0 8px 8px 0; text-align: center; padding: 7px 10px; font-size: 13px; }
button.primary { border-color: #93c5fd; background: var(--blue); color: white; }
button.primary:hover { background: #1d4ed8; border-color: #1d4ed8; }
button.danger { border-color: #fecaca; background: var(--red-soft); color: #b91c1c; }
button.danger:hover { border-color: #fca5a5; background: #fee2e2; }
input, select, textarea {
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text);
  border-radius: 8px;
  padding: 9px 10px;
  width: 100%;
  box-sizing: border-box;
  margin: 6px 0 10px;
  outline: none;
}
input:focus, select:focus, textarea:focus { border-color: #93c5fd; box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12); }
textarea { min-height: 128px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.5; }
label { display: flex; align-items: center; gap: 8px; margin: 6px 0 10px; color: var(--muted); }
.muted { color: var(--muted); }
.row { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
.tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 16px;
  padding: 4px;
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  background: var(--surface-soft);
}
.tabs button { width: 100%; margin: 0; text-align: center; border-color: transparent; background: transparent; padding: 8px 6px; font-size: 13px; }
.tabs button.active { background: var(--surface); border-color: var(--line); color: var(--blue); box-shadow: var(--shadow); }
.hidden { display: none; }
.warning { color: var(--amber); }
.preview {
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 16px;
  background: var(--surface);
  box-shadow: var(--shadow);
}
.preview h1, .preview h2, .preview h3 { margin-top: 0.75em; text-transform: none; color: var(--text); }
.pill {
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 3px 9px;
  font-size: 12px;
  font-weight: 700;
  background: var(--surface-soft);
}
.running { color: var(--amber); }
.completed, .approved { color: var(--green); }
.failed, .rejected { color: #b91c1c; }
.pending, .disabled { color: var(--muted); }
.awaiting_work, .awaiting_auto_review, .awaiting_review { color: var(--blue); }
.step {
  border: 1px solid var(--line-soft);
  border-radius: 8px;
  padding: 12px;
  margin: 0 0 10px;
  background: var(--surface);
  box-shadow: var(--shadow);
}
.step .row strong { overflow-wrap: anywhere; }
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: #111827;
  color: #f9fafb;
  border-radius: 8px;
  padding: 14px;
  font-size: 12px;
  line-height: 1.55;
}
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; align-items: start; }
.actions { margin: 12px 0 18px; }
#detail {
  max-width: 1180px;
  margin: 0 auto;
  color: var(--text);
}
#workspace {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#runsPanel > div:first-child,
#builderPanel,
#intakePanel,
#governancePanel {
  border-bottom: 1px solid var(--line-soft);
  padding-bottom: 14px;
  margin-bottom: 14px;
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --bg: #0f172a;
    --surface: #111827;
    --surface-soft: #1f2937;
    --text: #e5e7eb;
    --muted: #9ca3af;
    --line: #334155;
    --line-soft: #263244;
    --blue-soft: #172554;
    --green-soft: #052e16;
    --amber-soft: #451a03;
    --red-soft: #450a0a;
    --shadow: none;
  }
  pre { background: #020617; }
}
@media (max-width: 760px) {
  header { height: auto; min-height: 64px; padding: 14px 16px; align-items: flex-start; flex-direction: column; gap: 4px; }
  main { grid-template-columns: 1fr; min-height: auto; }
  aside { border-right: 0; border-bottom: 1px solid var(--line); }
  section { padding: 16px; }
}
</style>
</head>
<body>
<header>
  <h1>AgentFlow Dashboard</h1>
  <span id="workspace" class="muted"></span>
</header>
<main>
  <aside>
    <div class="tabs">
      <button class="inline active" id="runsTabButton" onclick="showTab('runs')">Runs</button>
      <button class="inline" id="builderTabButton" onclick="showTab('builder')">Builder</button>
      <button class="inline" id="epicsTabButton" onclick="showTab('epics')">Epics</button>
      <button class="inline" id="intakeTabButton" onclick="showTab('intake')">Intake</button>
      <button class="inline" id="governanceTabButton" onclick="showTab('governance')">Governance</button>
    </div>
    <div id="runsPanel">
    <div>
      <strong>Start Run</strong>
      <select id="pipeline"></select>
      <input id="runId" placeholder="run id" />
      <input id="context" placeholder="context: epic=ABC-1,env=qa" />
      <button class="primary" onclick="startRun()">Start run</button>
    </div>
    <div class="row"><strong>Runs</strong><span id="count" class="muted"></span></div>
    <div id="runs"></div>
    </div>
    <div id="builderPanel" class="hidden">
      <button class="primary" onclick="loadBuilder()">Load config</button>
      <button onclick="validateBuilder()">Validate</button>
      <button class="primary" onclick="saveBuilder()">Save with backup</button>
      <select id="templateSelect"></select>
      <button onclick="applyTemplate()">Apply template</button>
      <div id="builderStatus" class="muted"></div>
      <strong>Skills</strong>
      <textarea id="skillsEditor"></textarea>
      <strong>Agents</strong>
      <textarea id="agentsEditor"></textarea>
      <strong>Providers</strong>
      <textarea id="providersEditor"></textarea>
      <strong>Model Routing</strong>
      <textarea id="routingEditor"></textarea>
      <strong>Pipelines</strong>
      <textarea id="pipelinesEditor"></textarea>
      <strong>Add Pipeline Step</strong>
      <select id="builderPipeline"></select>
      <input id="stepAgent" placeholder="agent id" />
      <input id="stepRequires" placeholder="requires: path/a.md,path/b.json" />
      <input id="stepProduces" placeholder="produces: reports/{epic}/out.md" />
      <label><input id="stepAutoReview" type="checkbox" style="width:auto" /> auto_review</label>
      <input id="stepAutoReviewRunner" placeholder="auto_review_runner" />
      <label><input id="stepHumanReview" type="checkbox" style="width:auto" /> human_review</label>
      <button onclick="addPipelineStep()">Add step locally</button>
    </div>
    <div id="epicsPanel" class="hidden">
      <div class="row"><strong>Epics</strong><span id="epicCount" class="muted"></span></div>
      <div id="epics"></div>
    </div>
    <div id="intakePanel" class="hidden">
      <strong>Business Intake</strong>
      <input id="intakeEpic" placeholder="epic id, e.g. EPIC-123" />
      <input id="intakeTitle" placeholder="title" />
      <select id="intakeType">
        <option value="">auto type</option>
        <option value="jira_ticket">jira_ticket</option>
        <option value="confluence_spec">confluence_spec</option>
        <option value="prd">prd</option>
        <option value="business_rule">business_rule</option>
        <option value="workflow">workflow</option>
        <option value="api_spec">api_spec</option>
        <option value="technical_doc">technical_doc</option>
        <option value="qa_doc">qa_doc</option>
        <option value="release_doc">release_doc</option>
        <option value="legacy_behavior">legacy_behavior</option>
        <option value="reference">reference</option>
      </select>
      <select id="intakeUsage">
        <option value="attach_to_epic">attach_to_epic</option>
        <option value="new_epic">new_epic</option>
        <option value="core_business">core_business</option>
        <option value="reference_only">reference_only</option>
      </select>
      <input id="intakeAffected" placeholder="affected areas: checkout,payment" />
      <input id="intakeSourceUrl" placeholder="source URL" />
      <input id="intakeSourcePath" placeholder="server/local path in workspace or machine" />
      <textarea id="intakeSourceText" placeholder="paste Jira, Confluence, PRD, QA note, API spec, or requirement text"></textarea>
      <button class="primary" onclick="addIntake()">Add source</button>
      <button class="primary" onclick="prepareIntake()">Prepare full context</button>
      <button onclick="refreshIntake()">Refresh uploads</button>
      <button onclick="buildContextFromUi()">Build context</button>
      <button onclick="analyzeContextFromUi()">BA analyze offline</button>
      <button onclick="traceContextFromUi()">Build traceability</button>
      <input id="intakeMinScore" placeholder="min readiness score" value="80" />
      <button onclick="gateContextFromUi()">Check readiness gate</button>
      <button onclick="promoteKnowledgeFromUi()">Promote to knowledge base</button>
      <button onclick="showKnowledgeFromUi()">Knowledge status</button>
      <div id="intakeStatus" class="muted"></div>
      <div id="intakeUploads"></div>
    </div>
    <div id="governancePanel" class="hidden">
      <strong>Governance Gates</strong>
      <input id="governanceEpic" placeholder="epic id, e.g. EPIC-123" />
      <input id="governanceMinScore" placeholder="min readiness score" value="80" />
      <button class="primary" onclick="runGovernanceGate('business')">Business readiness</button>
      <button class="primary" onclick="runGovernanceGate('delivery')">Delivery readiness</button>
      <button onclick="openEpicArtifactFromUi('BUSINESS-READINESS.md')">Open business report</button>
      <button onclick="openEpicArtifactFromUi('DELIVERY-READINESS.md')">Open delivery report</button>
      <label><input id="governanceForcePromote" type="checkbox" style="width:auto" /> force promote</label>
      <button onclick="promoteKnowledgeFromGovernance()">Promote knowledge</button>
      <button onclick="loadGovernanceStatus()">Refresh status</button>
      <div id="governanceStatus" class="muted"></div>
      <div id="governanceFiles"></div>
    </div>
  </aside>
  <section>
    <div id="detail" class="muted">Select a run.</div>
  </section>
</main>
<script>
let selected = null;
let builderConfig = null;
async function json(url) {
  const res = await fetch(url);
  const body = await res.json();
  if (!res.ok) { throw new Error(body.error || res.statusText); }
  return body;
}
async function post(url, body = {}) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) { throw new Error(data.error || res.statusText); }
  return data;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function mdToHtml(text) {
  const lines = String(text || '').split('\\n');
  let inCode = false;
  return lines.map(line => {
    if (line.startsWith('\`\`\`') || line.startsWith('~~~')) {
      inCode = !inCode;
      return inCode ? '<pre>' : '</pre>';
    }
    if (inCode) return esc(line) + '\\n';
    if (line.startsWith('### ')) return '<h3>' + esc(line.slice(4)) + '</h3>';
    if (line.startsWith('## ')) return '<h2>' + esc(line.slice(3)) + '</h2>';
    if (line.startsWith('# ')) return '<h1>' + esc(line.slice(2)) + '</h1>';
    if (line.startsWith('- ')) return '<div>• ' + esc(line.slice(2)) + '</div>';
    return line.trim() ? '<p>' + esc(line) + '</p>' : '';
  }).join('');
}
function showTab(tab) {
  document.getElementById('runsPanel').classList.toggle('hidden', tab !== 'runs');
  document.getElementById('builderPanel').classList.toggle('hidden', tab !== 'builder');
  document.getElementById('epicsPanel').classList.toggle('hidden', tab !== 'epics');
  document.getElementById('intakePanel').classList.toggle('hidden', tab !== 'intake');
  document.getElementById('governancePanel').classList.toggle('hidden', tab !== 'governance');
  document.getElementById('runsTabButton').classList.toggle('active', tab === 'runs');
  document.getElementById('builderTabButton').classList.toggle('active', tab === 'builder');
  document.getElementById('epicsTabButton').classList.toggle('active', tab === 'epics');
  document.getElementById('intakeTabButton').classList.toggle('active', tab === 'intake');
  document.getElementById('governanceTabButton').classList.toggle('active', tab === 'governance');
  if (tab === 'builder' && !builderConfig) loadBuilder();
  if (tab === 'epics') loadEpics();
  if (tab === 'intake') refreshIntake();
  if (tab === 'governance') loadGovernanceStatus();
}
async function loadWorkspace() {
  const ws = await json('/api/workspace');
  document.getElementById('workspace').textContent = ws.name ? ws.name + ' - ' + ws.root : ws.root;
  document.getElementById('pipeline').innerHTML = (ws.pipelines || []).map(p => '<option value="' + esc(p.id) + '">' + esc(p.id) + '</option>').join('');
  document.getElementById('builderPipeline').innerHTML = (ws.pipelines || []).map(p => '<option value="' + esc(p.id) + '">' + esc(p.id) + '</option>').join('');
  const templates = await json('/api/templates');
  document.getElementById('templateSelect').innerHTML = templates.map(t => '<option value="' + esc(t.id) + '">' + esc(t.id) + ' - ' + esc(t.description) + '</option>').join('');
}
async function loadRuns() {
  const runs = await json('/api/runs');
  document.getElementById('count').textContent = runs.length;
  const list = document.getElementById('runs');
  list.innerHTML = runs.map(run => {
    const step = run.steps[run.currentStepIdx] || {};
    const active = selected === run.runId ? ' active' : '';
    return '<button class="' + active + '" onclick="selectRun(\\'' + esc(run.runId) + '\\')">' +
      '<div class="row"><strong>' + esc(run.runId) + '</strong><span class="pill ' + esc(run.status) + '">' + esc(run.status) + '</span></div>' +
      '<div class="muted">' + esc(run.pipelineId) + '</div>' +
      '<div class="muted">' + esc(step.stepIdx) + ':' + esc(step.agent) + ' ' + esc(step.status) + '</div>' +
    '</button>';
  }).join('');
  if (selected) { await renderRun(selected); }
}
async function loadEpics() {
  const epics = await json('/api/epics');
  document.getElementById('epicCount').textContent = epics.length;
  document.getElementById('epics').innerHTML = epics.length ? epics.map(epic => {
    const total = (epic.stepDetails || []).length;
    const done = (epic.stepDetails || []).filter(s => s.status === 'done').length;
    return '<button onclick="renderEpic(\\'' + esc(epic.id) + '\\')">' +
      '<div class="row"><strong>' + esc(epic.id) + '</strong><span class="pill ' + esc(epic.status) + '">' + esc(epic.status) + '</span></div>' +
      '<div class="muted">' + esc(done) + '/' + esc(total) + ' ' + esc(epic.pipeline || '') + '</div>' +
      '<div>' + esc(epic.title || '') + '</div>' +
    '</button>';
  }).join('') : '<p class="muted">No epics found.</p>';
}
async function renderEpic(epicId) {
  const epics = await json('/api/epics');
  const epic = epics.find(e => e.id === epicId);
  if (!epic) return;
  document.getElementById('detail').innerHTML =
    '<div class="row"><h2>' + esc(epic.id) + '</h2><span class="pill ' + esc(epic.status) + '">' + esc(epic.status) + '</span></div>' +
    '<p>' + esc(epic.title || '') + '</p>' +
    '<p class="muted">' + esc(epic.pipeline || '') + ' - ' + esc(epic.statePath) + '</p>' +
    '<h3>Steps</h3>' +
    (epic.stepDetails || []).map((s, i) => '<div class="step"><div class="row"><strong>' + esc(i) + '. ' + esc(s.agent) + '</strong><span class="' + esc(s.status) + '">' + esc(s.status) + '</span></div><div class="muted">' + esc(s.startedAt || '') + ' ' + esc(s.finishedAt || '') + '</div></div>').join('') +
    '<h3>Inputs</h3><pre>' + esc(JSON.stringify(epic.inputs || {}, null, 2)) + '</pre>';
}
async function refreshIntake() {
  const epic = document.getElementById('intakeEpic').value.trim();
  const uploads = await json('/api/intake/uploads' + (epic ? '?epic=' + encodeURIComponent(epic) : ''));
  document.getElementById('intakeUploads').innerHTML = uploads.length ? uploads.map(upload => {
    const target = upload.target ? upload.target.id : '';
    return '<div class="step">' +
      '<div class="row"><strong>' + esc(upload.id) + '</strong><span class="pill ' + esc(upload.status) + '">' + esc(upload.status) + '</span></div>' +
      '<div>' + esc(upload.title) + '</div>' +
      '<div class="muted">' + esc(upload.sourceType) + ' - rev ' + esc(upload.revision || 1) + ' - ' + esc(upload.usageType) + (target ? ' -> ' + esc(target) : '') + '</div>' +
      '<button class="inline" onclick="classifyIntake(\\'' + esc(upload.id) + '\\')">Classify</button>' +
      '<button class="inline" onclick="attachIntake(\\'' + esc(upload.id) + '\\')">Attach</button>' +
      '<button class="inline" onclick="updateIntake(\\'' + esc(upload.id) + '\\')">Update</button>' +
      '<button class="inline" onclick="diffIntake(\\'' + esc(upload.id) + '\\')">Diff</button>' +
    '</div>';
  }).join('') : '<p class="muted">No intake uploads found.</p>';
  if (epic) await renderIntakeStatus(epic);
}
async function renderIntakeStatus(epic) {
  try {
    const status = await json('/api/intake/status?epic=' + encodeURIComponent(epic));
    document.getElementById('intakeStatus').innerHTML =
      '<strong>' + esc(epic) + '</strong> - ' + esc(status.uploads.length) + ' upload(s) - ' + (status.freshness.stale ? '<span class="warning">stale</span>' : '<span class="completed">fresh</span>') + '<br>' +
      (status.freshness.reasons || []).map(r => '<span class="warning">' + esc(r) + '</span>').join('<br>') +
      ((status.freshness.reasons || []).length ? '<br>' : '') +
      status.contextFiles.map(f => (f.exists ? 'ok ' : 'missing ') + esc(f.path)).join('<br>');
  } catch (err) {
    document.getElementById('intakeStatus').textContent = err.message;
  }
}
async function addIntake() {
  try {
    const body = {
      epic: document.getElementById('intakeEpic').value.trim(),
      title: document.getElementById('intakeTitle').value.trim(),
      type: document.getElementById('intakeType').value,
      usage: document.getElementById('intakeUsage').value,
      affected: document.getElementById('intakeAffected').value,
      sourceUrl: document.getElementById('intakeSourceUrl').value.trim(),
      sourcePath: document.getElementById('intakeSourcePath').value.trim(),
      sourceText: document.getElementById('intakeSourceText').value.trim(),
    };
    const upload = await post('/api/intake/add', body);
    document.getElementById('intakeStatus').textContent = 'Added ' + upload.id;
    await refreshIntake();
  } catch (err) { alert(err.message); }
}
async function prepareIntake() {
  try {
    const body = {
      epic: document.getElementById('intakeEpic').value.trim(),
      title: document.getElementById('intakeTitle').value.trim(),
      type: document.getElementById('intakeType').value,
      usage: document.getElementById('intakeUsage').value || 'attach_to_epic',
      affected: document.getElementById('intakeAffected').value,
      sourceUrl: document.getElementById('intakeSourceUrl').value.trim(),
      sourcePath: document.getElementById('intakeSourcePath').value.trim(),
      sourceText: document.getElementById('intakeSourceText').value.trim(),
      analyze: true,
      trace: true,
      gate: false,
    };
    const result = await post('/api/intake/prepare', body);
    document.getElementById('intakeStatus').textContent = 'Prepared: ' + result.files.join(', ');
    document.getElementById('detail').innerHTML =
      '<h2>Intake preflight: ' + esc(result.epicId) + '</h2>' +
      '<p class="muted">Upload ' + esc(result.upload.id) + '</p>' +
      '<pre>' + esc(JSON.stringify(result, null, 2)) + '</pre>';
    await refreshIntake();
  } catch (err) { alert(err.message); }
}
async function classifyIntake(uploadId) {
  try {
    await post('/api/intake/classify', { uploadId });
    await refreshIntake();
  } catch (err) { alert(err.message); }
}
async function updateIntake(uploadId) {
  const sourceText = prompt('Paste updated source text') || '';
  if (!sourceText.trim()) return;
  try {
    await post('/api/intake/update', { uploadId, sourceText });
    await refreshIntake();
  } catch (err) { alert(err.message); }
}
async function diffIntake(uploadId) {
  try {
    const result = await post('/api/intake/diff', { uploadId });
    document.getElementById('detail').innerHTML =
      '<h2>Upload diff</h2>' +
      '<p class="muted">' + esc(uploadId) + ' rev ' + esc(result.previousRevision || '-') + ' -> ' + esc(result.revision) + '</p>' +
      '<pre>' + esc(result.diff) + '</pre>';
  } catch (err) { alert(err.message); }
}
async function attachIntake(uploadId) {
  const epic = document.getElementById('intakeEpic').value.trim() || prompt('Epic id') || '';
  if (!epic) return;
  try {
    await post('/api/intake/attach', { uploadId, epic });
    document.getElementById('intakeEpic').value = epic;
    await refreshIntake();
  } catch (err) { alert(err.message); }
}
async function buildContextFromUi() {
  const epic = document.getElementById('intakeEpic').value.trim();
  if (!epic) { alert('epic id is required'); return; }
  try {
    const result = await post('/api/intake/build-context', { epic });
    document.getElementById('intakeStatus').textContent = 'Context built: ' + result.files.join(', ');
    await refreshIntake();
  } catch (err) { alert(err.message); }
}
async function analyzeContextFromUi() {
  const epic = document.getElementById('intakeEpic').value.trim();
  if (!epic) { alert('epic id is required'); return; }
  try {
    const result = await post('/api/intake/analyze', { epic });
    document.getElementById('intakeStatus').textContent = 'BA artifacts written: ' + result.files.join(', ');
    await refreshIntake();
  } catch (err) { alert(err.message); }
}
async function traceContextFromUi() {
  const epic = document.getElementById('intakeEpic').value.trim();
  if (!epic) { alert('epic id is required'); return; }
  try {
    const result = await post('/api/intake/trace', { epic });
    document.getElementById('intakeStatus').textContent = 'Traceability score ' + result.readiness.score + '%: ' + result.files.join(', ');
    document.getElementById('detail').innerHTML =
      '<h2>Traceability: ' + esc(epic) + '</h2>' +
      '<p class="muted">Score ' + esc(result.readiness.score) + '% (' + esc(result.readiness.ready) + '/' + esc(result.readiness.total) + ' ready)</p>' +
      (result.readiness.blockers.length ? '<h3>Blockers</h3><pre>' + esc(result.readiness.blockers.join('\\n')) + '</pre>' : '') +
      '<h3>Items</h3><pre>' + esc(JSON.stringify(result.items, null, 2)) + '</pre>';
    await refreshIntake();
  } catch (err) { alert(err.message); }
}
function currentGovernanceEpic() {
  const governanceEpic = document.getElementById('governanceEpic').value.trim();
  const intakeEpic = document.getElementById('intakeEpic').value.trim();
  const epic = governanceEpic || intakeEpic;
  if (epic) {
    document.getElementById('governanceEpic').value = epic;
    document.getElementById('intakeEpic').value = epic;
  }
  return epic;
}
async function gateContextFromUi() {
  const epic = document.getElementById('intakeEpic').value.trim();
  const minScore = Number(document.getElementById('intakeMinScore').value || '80');
  if (!epic) { alert('epic id is required'); return; }
  try {
    const result = await post('/api/intake/gate', { epic, minScore });
    renderGateResult(epic, result);
    await refreshIntake();
  } catch (err) {
    document.getElementById('intakeStatus').textContent = err.message;
    try {
      const result = await postAllow422('/api/intake/gate', { epic, minScore });
      renderGateResult(epic, result);
      await refreshIntake();
    } catch (inner) { alert(inner.message); }
  }
}
async function runGovernanceGate(type) {
  const epic = currentGovernanceEpic();
  const minScore = Number(document.getElementById('governanceMinScore').value || '80');
  if (!epic) { alert('epic id is required'); return; }
  try {
    const result = await postAllow422('/api/intake/gate', { epic, type, minScore });
    renderGateResult(epic, result);
    document.getElementById('governanceStatus').textContent =
      type + ' gate ' + (result.ok ? 'PASS' : 'FAIL') + ': ' + result.score + '% / required ' + result.minScore + '%';
    await loadGovernanceStatus();
  } catch (err) { alert(err.message); }
}
async function postAllow422(url, body = {}) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok && res.status !== 422) { throw new Error(data.error || res.statusText); }
  return data;
}
function renderGateResult(epic, result) {
  document.getElementById('intakeStatus').textContent = 'Readiness ' + (result.ok ? 'PASS' : 'FAIL') + ': ' + result.score + '%';
  document.getElementById('detail').innerHTML =
    '<h2>' + esc(result.mode || 'readiness') + ' Gate: ' + esc(epic) + '</h2>' +
    '<p class="' + (result.ok ? 'completed' : 'failed') + '">' + (result.ok ? 'PASS' : 'FAIL') + ' - score ' + esc(result.score) + '% / required ' + esc(result.minScore) + '%</p>' +
    '<button class="inline" onclick="openEpicArtifactFromUi(\\'' + esc(result.mode === 'delivery' ? 'READINESS-CHECK.md' : 'BUSINESS-READINESS.md') + '\\')">Open gate report</button>' +
    (result.blockers.length ? '<h3>Blockers</h3><pre>' + esc(result.blockers.join('\\n')) + '</pre>' : '') +
    '<h3>Traceability</h3><pre>' + esc(JSON.stringify(result.traceability.items, null, 2)) + '</pre>';
}
async function loadGovernanceStatus() {
  const epic = currentGovernanceEpic();
  if (!epic) {
    document.getElementById('governanceStatus').textContent = 'Set an epic id to inspect gates.';
    document.getElementById('governanceFiles').innerHTML = '';
    return;
  }
  try {
    const status = await json('/api/intake/status?epic=' + encodeURIComponent(epic));
    const names = ['BUSINESS-READINESS.md', 'READINESS-CHECK.md', 'DELIVERY-READINESS.md', 'IMPLEMENTATION-NOTES.md', 'APPROVAL.md', 'TEST-SCRIPT.md'];
    const tracked = status.contextFiles.filter(f => names.includes(f.name));
    document.getElementById('governanceStatus').textContent =
      'Context ' + status.freshness.status + ' - ' + status.uploads.length + ' source(s).';
    document.getElementById('governanceFiles').innerHTML = tracked.map(f =>
      '<div class="step"><div class="row"><strong>' + esc(f.name) + '</strong><span class="' + (f.exists ? 'completed' : 'warning') + '">' + (f.exists ? 'ok' : 'missing') + '</span></div>' +
      '<div class="muted">' + esc(f.path) + '</div>' +
      (f.exists ? '<button class="inline" onclick="openEpicArtifactFromUi(\\'' + esc(f.name) + '\\')">Open</button>' : '') +
      '</div>'
    ).join('');
  } catch (err) {
    document.getElementById('governanceStatus').textContent = err.message;
  }
}
async function openEpicArtifactFromUi(fileName) {
  const epic = currentGovernanceEpic();
  if (!epic) { alert('epic id is required'); return; }
  try {
    const data = await json('/api/intake/artifact?epic=' + encodeURIComponent(epic) + '&file=' + encodeURIComponent(fileName));
    const body = data.kind === 'markdown'
      ? '<div class="preview">' + mdToHtml(data.text) + '</div>'
      : '<pre>' + esc(data.kind === 'json' && data.parsed ? JSON.stringify(data.parsed, null, 2) : data.text) + '</pre>';
    document.getElementById('detail').innerHTML =
      '<h2>' + esc(data.name) + '</h2>' +
      '<p class="muted">' + esc(data.path) + '</p>' +
      body;
  } catch (err) { alert(err.message); }
}
async function promoteKnowledgeFromUi() {
  const epic = document.getElementById('intakeEpic').value.trim();
  if (!epic) { alert('epic id is required'); return; }
  try {
    const result = await post('/api/intake/promote', { epic });
    document.getElementById('intakeStatus').textContent = 'Promoted: ' + result.files.join(', ');
    await showKnowledgeFromUi();
  } catch (err) { alert(err.message); }
}
async function promoteKnowledgeFromGovernance() {
  const epic = currentGovernanceEpic();
  const force = document.getElementById('governanceForcePromote').checked;
  if (!epic) { alert('epic id is required'); return; }
  try {
    const result = await post('/api/intake/promote', { epic, force });
    document.getElementById('governanceStatus').textContent = 'Promoted: ' + result.files.join(', ');
    await showKnowledgeFromUi();
  } catch (err) {
    document.getElementById('governanceStatus').textContent = err.message;
    alert(err.message);
  }
}
async function showKnowledgeFromUi() {
  try {
    const result = await json('/api/intake/knowledge');
    document.getElementById('detail').innerHTML =
      '<h2>Business Knowledge Base</h2>' +
      '<p class="muted">' + esc(result.root) + '</p>' +
      result.files.map(f => '<div class="step"><strong>' + esc(f.name) + '</strong><div class="' + (f.exists ? 'completed' : 'warning') + '">' + (f.exists ? 'ok ' : 'missing ') + esc(f.path) + '</div></div>').join('');
  } catch (err) { alert(err.message); }
}
async function selectRun(runId) {
  selected = runId;
  await loadRuns();
  await renderRun(runId);
}
async function renderRun(runId) {
  const run = await json('/api/runs/' + encodeURIComponent(runId));
  const logs = await json('/api/runs/' + encodeURIComponent(runId) + '/logs');
  const artifacts = await json('/api/runs/' + encodeURIComponent(runId) + '/artifacts');
  document.getElementById('detail').innerHTML =
    '<div class="row"><h2>' + esc(run.runId) + '</h2><span class="pill ' + esc(run.status) + '">' + esc(run.status) + '</span></div>' +
    '<p class="muted">' + esc(run.pipelineId) + ' - updated ' + esc(run.updatedAt) + '</p>' +
    '<div class="actions">' + actionButtons(run) + '</div>' +
    '<div class="grid"><div><h3>Steps</h3>' +
    run.steps.map(s => '<div class="step"><div class="row"><strong>' + esc(s.stepIdx) + '. ' + esc(s.agent) + '</strong><span class="' + esc(s.status) + '">' + esc(s.status) + '</span></div><div class="muted">rev ' + esc(s.revision) + '</div>' + (s.rejectReason ? '<div>' + esc(s.rejectReason) + '</div>' : '') + '</div>').join('') +
    '</div><div><h3>Artifacts</h3>' +
    (artifacts.length ? artifacts.map(a => artifactRow(run.runId, a)).join('') : '<p class="muted">No artifacts yet.</p>') +
    '</div></div><h3>Context</h3><pre>' + esc(JSON.stringify(run.context, null, 2)) + '</pre>' +
    '<h3>Latest Logs</h3>' +
    (logs.length ? logs.slice(0, 5).map(l => '<div class="step"><button class="inline" onclick="viewLog(\\'' + esc(run.runId) + '\\', \\'' + esc(encodeURIComponent(l.file)) + '\\')">Full log</button><pre>' + esc(l.file + '\\n' + JSON.stringify(l.entry, null, 2).slice(0, 4000)) + '</pre></div>').join('') : '<p class="muted">No logs yet.</p>');
}
function artifactRow(runId, a) {
  const encodedPath = esc(encodeURIComponent(a.path));
  const controls = a.exists
    ? '<button class="inline" onclick="viewArtifact(\\'' + esc(runId) + '\\', \\'' + encodedPath + '\\')">Preview</button>' +
      '<button class="inline" onclick="downloadArtifact(\\'' + esc(runId) + '\\', \\'' + encodedPath + '\\')">Download</button>' +
      '<button class="inline" onclick="showArtifactPath(\\'' + esc(a.absPath) + '\\')">Path</button>' +
      '<button class="inline" onclick="diffArtifact(\\'' + esc(runId) + '\\', \\'' + encodedPath + '\\')">Diff</button>'
    : '<div class="warning">' + esc(a.warning || 'Artifact is missing') + '</div>';
  const readable = a.readable ? 'previewable' : 'download only';
  return '<div class="step"><strong>' + esc(a.path) + '</strong><div class="muted">step ' + esc(a.stepIdx) + ' rev ' + esc(a.revision) + ' - ' + (a.exists ? esc(a.size) + ' bytes - ' + readable : 'missing') + '</div>' + controls + '</div>';
}
function actionButtons(run) {
  const step = run.steps[run.currentStepIdx] || {};
  let html = '';
  if (run.status === 'running' && step.status === 'awaiting_work') html += '<button class="inline primary" onclick="runCurrent(\\'' + esc(run.runId) + '\\')">Run current step</button>';
  if (run.status === 'running' && step.status === 'awaiting_auto_review') html += '<button class="inline primary" onclick="runCurrent(\\'' + esc(run.runId) + '\\')">Run auto-review</button>';
  if (run.status === 'running' && step.status === 'awaiting_review') html += '<button class="inline primary" onclick="approveRun(\\'' + esc(run.runId) + '\\')">Approve</button><button class="inline" onclick="rejectRun(\\'' + esc(run.runId) + '\\')">Reject</button>';
  if (run.status === 'running' && step.status === 'rejected') html += '<button class="inline primary" onclick="rerunRun(\\'' + esc(run.runId) + '\\')">Rerun</button>';
  html += '<button class="inline danger" onclick="deleteRun(\\'' + esc(run.runId) + '\\')">Delete</button>';
  return html;
}
function parseContext(text) {
  const out = {};
  for (const pair of String(text || '').split(',')) {
    if (!pair.trim()) continue;
    const idx = pair.indexOf('=');
    if (idx > 0) out[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return out;
}
async function startRun() {
  try {
    const pipelineId = document.getElementById('pipeline').value;
    const runId = document.getElementById('runId').value;
    const context = parseContext(document.getElementById('context').value);
    const run = await post('/api/runs/start', { pipelineId, runId, context });
    selected = run.runId;
    await loadRuns();
  } catch (err) { alert(err.message); }
}
async function runCurrent(runId) {
  try { await post('/api/runs/' + encodeURIComponent(runId) + '/exec', {}); await loadRuns(); } catch (err) { alert(err.message); }
}
async function approveRun(runId) {
  try { await post('/api/runs/' + encodeURIComponent(runId) + '/approve', {}); await loadRuns(); } catch (err) { alert(err.message); }
}
async function rejectRun(runId) {
  const reason = prompt('Reject reason') || '';
  try { await post('/api/runs/' + encodeURIComponent(runId) + '/reject', { reason }); await loadRuns(); } catch (err) { alert(err.message); }
}
async function rerunRun(runId) {
  const feedback = prompt('Rerun feedback') || '';
  try { await post('/api/runs/' + encodeURIComponent(runId) + '/rerun', { feedback }); await loadRuns(); } catch (err) { alert(err.message); }
}
async function deleteRun(runId) {
  if (!confirm('Delete run ' + runId + '?')) return;
  try { await post('/api/runs/' + encodeURIComponent(runId) + '/delete', {}); selected = null; await loadRuns(); document.getElementById('detail').textContent = 'Select a run.'; } catch (err) { alert(err.message); }
}
async function viewArtifact(runId, encodedPath) {
  try {
    const data = await json('/api/runs/' + encodeURIComponent(runId) + '/artifacts/content?path=' + encodedPath);
    const body = data.kind === 'markdown'
      ? '<div class="preview">' + mdToHtml(data.text) + '</div>'
      : '<pre>' + esc(data.kind === 'json' && data.parsed ? JSON.stringify(data.parsed, null, 2) : data.text) + '</pre>';
    document.getElementById('detail').innerHTML += '<h3>Artifact: ' + esc(data.path) + '</h3><div class="muted">' + esc(data.absPath) + '</div>' + body;
  } catch (err) { alert(err.message); }
}
function downloadArtifact(runId, encodedPath) {
  window.location.href = '/api/runs/' + encodeURIComponent(runId) + '/artifacts/download?path=' + encodedPath;
}
function showArtifactPath(absPath) {
  document.getElementById('detail').innerHTML += '<h3>Artifact path</h3><pre>' + esc(absPath) + '</pre>';
}
async function diffArtifact(runId, encodedPath) {
  try {
    const data = await json('/api/runs/' + encodeURIComponent(runId) + '/artifacts/diff?path=' + encodedPath);
    document.getElementById('detail').innerHTML += '<h3>Artifact diff: ' + esc(data.path) + '</h3>' +
      (data.warning ? '<p class="warning">' + esc(data.warning) + '</p>' : '') +
      (data.diff ? '<pre>' + esc(data.diff) + '</pre>' : '') +
      (data.current ? '<pre>' + esc(data.current) + '</pre>' : '');
  } catch (err) { alert(err.message); }
}
async function viewLog(runId, encodedFile) {
  try {
    const data = await json('/api/runs/' + encodeURIComponent(runId) + '/logs/' + encodedFile);
    document.getElementById('detail').innerHTML += '<h3>Log: ' + esc(data.file) + '</h3><pre>' + esc(data.text) + '</pre>';
  } catch (err) { alert(err.message); }
}
async function loadBuilder() {
  builderConfig = await json('/api/config');
  document.getElementById('skillsEditor').value = JSON.stringify(builderConfig.skills || [], null, 2);
  document.getElementById('agentsEditor').value = JSON.stringify(builderConfig.agents || [], null, 2);
  document.getElementById('providersEditor').value = JSON.stringify(builderConfig.providers || {}, null, 2);
  document.getElementById('routingEditor').value = JSON.stringify(builderConfig.model_routing || {}, null, 2);
  document.getElementById('pipelinesEditor').value = JSON.stringify(builderConfig.pipelines || [], null, 2);
  document.getElementById('builderPipeline').innerHTML = (builderConfig.pipelines || []).map(p => '<option value="' + esc(p.id) + '">' + esc(p.id) + '</option>').join('');
  document.getElementById('builderStatus').textContent = 'Loaded current workspace config.';
}
function readBuilderConfig() {
  const config = builderConfig || {};
  return {
    version: config.version || '1',
    name: config.name || 'AgentFlow Workspace',
    skills: JSON.parse(document.getElementById('skillsEditor').value || '[]'),
    agents: JSON.parse(document.getElementById('agentsEditor').value || '[]'),
    environment: config.environment || {},
    providers: JSON.parse(document.getElementById('providersEditor').value || '{}'),
    model_routing: JSON.parse(document.getElementById('routingEditor').value || '{}'),
    slash_commands: config.slash_commands || [],
    state: config.state,
    sidebar: config.sidebar,
    pipelines: JSON.parse(document.getElementById('pipelinesEditor').value || '[]'),
  };
}
async function validateBuilder() {
  try {
    const result = await post('/api/config/validate', { config: readBuilderConfig() });
    document.getElementById('builderStatus').textContent = result.ok ? 'Valid config.' : 'Invalid config.';
  } catch (err) {
    document.getElementById('builderStatus').textContent = err.message;
  }
}
async function saveBuilder() {
  try {
    const config = readBuilderConfig();
    await post('/api/config/validate', { config });
    const saved = await post('/api/config/save', { config });
    builderConfig = saved.config;
    document.getElementById('builderStatus').textContent = 'Saved. Backup created before write.';
    await loadWorkspace();
  } catch (err) {
    document.getElementById('builderStatus').textContent = err.message;
  }
}
async function applyTemplate() {
  try {
    const id = document.getElementById('templateSelect').value;
    const saved = await post('/api/templates/apply', { id, force: true });
    builderConfig = saved.config;
    document.getElementById('builderStatus').textContent = 'Template applied. Backup created before write.';
    await loadWorkspace();
    await loadBuilder();
  } catch (err) {
    document.getElementById('builderStatus').textContent = err.message;
  }
}
function csv(text) {
  return String(text || '').split(',').map(s => s.trim()).filter(Boolean);
}
function addPipelineStep() {
  try {
    const pipelineId = document.getElementById('builderPipeline').value;
    const pipelines = JSON.parse(document.getElementById('pipelinesEditor').value || '[]');
    const pipeline = pipelines.find(p => p.id === pipelineId);
    if (!pipeline) throw new Error('Pipeline not found');
    const step = {
      agent: document.getElementById('stepAgent').value.trim(),
      requires: csv(document.getElementById('stepRequires').value),
      produces: csv(document.getElementById('stepProduces').value),
      auto_review: document.getElementById('stepAutoReview').checked,
      human_review: document.getElementById('stepHumanReview').checked,
    };
    const runner = document.getElementById('stepAutoReviewRunner').value.trim();
    if (runner) step.auto_review_runner = runner;
    if (!step.agent) throw new Error('agent id is required');
    pipeline.steps = Array.isArray(pipeline.steps) ? pipeline.steps : [];
    pipeline.steps.push(step);
    document.getElementById('pipelinesEditor').value = JSON.stringify(pipelines, null, 2);
    document.getElementById('builderStatus').textContent = 'Step added locally. Validate before save.';
  } catch (err) {
    document.getElementById('builderStatus').textContent = err.message;
  }
}
loadWorkspace();
loadRuns();
setInterval(loadRuns, 1500);
</script>
</body>
</html>`;
}
