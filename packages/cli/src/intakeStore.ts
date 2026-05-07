import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import type { WorkspaceConfig } from '@agentflow/core';
import { epicsRoot } from './epicsList';

export type IntakeSourceType =
  | 'jira_ticket'
  | 'confluence_spec'
  | 'prd'
  | 'business_rule'
  | 'workflow'
  | 'api_spec'
  | 'technical_doc'
  | 'qa_doc'
  | 'release_doc'
  | 'legacy_behavior'
  | 'reference'
  | 'unknown';

export type IntakeUsageType = 'new_epic' | 'attach_to_epic' | 'core_business' | 'reference_only';

export interface IntakeMetadata {
  id: string;
  title: string;
  sourceType: IntakeSourceType;
  usageType: IntakeUsageType;
  status: 'uploaded' | 'classified' | 'attached' | 'context_built' | 'stale';
  sourceName: string;
  sourcePath?: string;
  sourceUrl?: string;
  uploadedAt: string;
  revisedAt?: string;
  classifiedAt?: string;
  attachedAt?: string;
  contextBuiltAt?: string;
  target?: {
    type: 'epic';
    id: string;
  };
  affectedAreas: string[];
  confidence: number;
  files: {
    metadata: string;
    original?: string;
    extracted?: string;
  };
  revision?: number;
  contentHash?: string;
  revisions?: IntakeRevision[];
  notes: string[];
}

export interface IntakeRevision {
  revision: number;
  archivedAt: string;
  sourceName: string;
  sourcePath?: string;
  sourceUrl?: string;
  contentHash?: string;
  files: {
    metadata: string;
    original?: string;
    extracted?: string;
  };
}

export interface CreateUploadOptions {
  title?: string;
  sourceType?: IntakeSourceType;
  usageType?: IntakeUsageType;
  epicId?: string;
  affectedAreas?: string[];
  sourceUrl?: string;
}

export interface UpdateUploadOptions {
  title?: string;
  sourceUrl?: string;
}

export interface BuildContextResult {
  epicId: string;
  uploadCount: number;
  files: string[];
}

export interface UploadDiffResult {
  uploadId: string;
  revision: number;
  previousRevision: number | null;
  previousFile: string | null;
  currentFile: string | null;
  diff: string;
}

export interface TraceItem {
  id: string;
  text: string;
  source: string;
  sourceType: IntakeSourceType | 'artifact';
  area: string;
  businessRules: string[];
  acceptanceCriteria: string[];
  tests: string[];
  status: 'ready' | 'needs_ac' | 'needs_rule' | 'needs_test';
}

export interface TraceabilityResult {
  epicId: string;
  mode: 'business' | 'delivery';
  readiness: {
    score: number;
    total: number;
    ready: number;
    needsAc: number;
    needsRule: number;
    needsTest: number;
    blockers: string[];
  };
  items: TraceItem[];
  files: string[];
}

export interface ReadinessGateResult {
  epicId: string;
  mode: 'business' | 'delivery';
  ok: boolean;
  minScore: number;
  score: number;
  blockers: string[];
  traceability: TraceabilityResult;
}

export interface ContextFreshness {
  stale: boolean;
  reasons: string[];
  latestSourceAt: string | null;
  contextBuiltAt: string | null;
}

export interface KnowledgeBaseStatus {
  root: string;
  files: Array<{ name: string; path: string; exists: boolean }>;
}

export interface PromoteKnowledgeResult {
  epicId: string;
  files: string[];
}

export interface PrepareEpicOptions extends CreateUploadOptions {
  analyze?: boolean;
  trace?: boolean;
  gate?: boolean;
  gateType?: 'business' | 'delivery';
  minScore?: number;
  promote?: boolean;
  forcePromote?: boolean;
}

export interface PrepareEpicResult {
  epicId: string;
  upload: IntakeMetadata;
  context: BuildContextResult;
  analysisFiles: string[];
  traceability?: TraceabilityResult;
  gate?: ReadinessGateResult;
  promoted?: PromoteKnowledgeResult;
  files: string[];
}

const KNOWLEDGE_FILES = {
  core: 'CORE-BUSINESS.md',
  domain: 'DOMAIN-MODEL.md',
  rules: 'BUSINESS-RULES.md',
  glossary: 'GLOSSARY.md',
  decisions: 'DECISIONS.md',
  sourceIndex: 'source-index.json',
} as const;

export interface BusinessAnalysisArtifacts {
  domainModel: string;
  businessRules: string;
  acceptanceCriteria: string;
  gapAnalysis: string;
  implementationBrief: string;
}

export interface EpicContextSnapshot {
  requirement: string;
  businessContext: string;
  openQuestions: string;
  contextPack: string;
  sources: string;
}

export const BUSINESS_ANALYSIS_FILES = {
  domainModel: 'DOMAIN-MODEL.md',
  businessRules: 'BUSINESS-RULES.md',
  acceptanceCriteria: 'ACCEPTANCE-CRITERIA.md',
  gapAnalysis: 'GAP-ANALYSIS.md',
  implementationBrief: 'IMPLEMENTATION-BRIEF.md',
} as const;

export const TRACEABILITY_FILES = {
  json: 'TRACEABILITY.json',
  markdown: 'TRACEABILITY.md',
  businessReadiness: 'BUSINESS-READINESS.md',
  readiness: 'READINESS-CHECK.md',
} as const;

const TEXT_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.json',
  '.yaml',
  '.yml',
  '.csv',
  '.log',
  '.xml',
  '.html',
]);

const SOURCE_TYPES: ReadonlyArray<IntakeSourceType> = [
  'jira_ticket',
  'confluence_spec',
  'prd',
  'business_rule',
  'workflow',
  'api_spec',
  'technical_doc',
  'qa_doc',
  'release_doc',
  'legacy_behavior',
  'reference',
  'unknown',
];

const USAGE_TYPES: ReadonlyArray<IntakeUsageType> = ['new_epic', 'attach_to_epic', 'core_business', 'reference_only'];

export function assertSourceType(value: string | undefined): IntakeSourceType | undefined {
  if (!value) { return undefined; }
  if (SOURCE_TYPES.includes(value as IntakeSourceType)) { return value as IntakeSourceType; }
  throw new Error(`Invalid intake type "${value}". Allowed: ${SOURCE_TYPES.join(', ')}`);
}

export function assertUsageType(value: string | undefined): IntakeUsageType | undefined {
  if (!value) { return undefined; }
  if (USAGE_TYPES.includes(value as IntakeUsageType)) { return value as IntakeUsageType; }
  throw new Error(`Invalid intake usage "${value}". Allowed: ${USAGE_TYPES.join(', ')}`);
}

export function createUpload(workspaceRoot: string, source: string, options: CreateUploadOptions = {}): IntakeMetadata {
  const now = new Date();
  const uploadedAt = now.toISOString();
  const title = options.title ?? inferTitle(source);
  const sourceType = options.sourceType ?? classifySource(source, title, readIfText(workspaceRoot, source)).sourceType;
  const usageType = options.usageType ?? (options.epicId ? 'attach_to_epic' : 'reference_only');
  const id = makeUploadId(now, title);
  const dir = path.join(intakeRoot(workspaceRoot), uploadedAt.slice(0, 10), id);
  fs.mkdirSync(dir, { recursive: true });

  const metadataPath = path.join(dir, 'metadata.json');
  const files: IntakeMetadata['files'] = { metadata: relative(workspaceRoot, metadataPath) };
  const isUrl = looksLikeUrl(source) || !!options.sourceUrl;
  const sourceUrl = options.sourceUrl ?? (isUrl ? source : undefined);
  const notes: string[] = [];

  if (!isUrl && fs.existsSync(path.resolve(workspaceRoot, source))) {
    copyLocalSource(workspaceRoot, source, dir, files, notes);
  } else if (!isUrl && fs.existsSync(source)) {
    copyLocalSource(workspaceRoot, source, dir, files, notes);
  } else if (sourceUrl) {
    const urlFile = path.join(dir, 'source.url');
    fs.writeFileSync(urlFile, sourceUrl + '\n', 'utf8');
    files.original = relative(workspaceRoot, urlFile);
    const extracted = path.join(dir, 'extracted.md');
    fs.writeFileSync(extracted, `# ${title}\n\nSource URL: ${sourceUrl}\n`, 'utf8');
    files.extracted = relative(workspaceRoot, extracted);
    notes.push('URL source stored as reference. Fetch/summarize integration can enrich this later.');
  } else {
    const sourceFile = path.join(dir, 'source.txt');
    fs.writeFileSync(sourceFile, source + '\n', 'utf8');
    files.original = relative(workspaceRoot, sourceFile);
    files.extracted = relative(workspaceRoot, sourceFile);
    notes.push('Inline text source stored as source.txt.');
  }

  const metadata: IntakeMetadata = {
    id,
    title,
    sourceType,
    usageType,
    status: options.epicId ? 'attached' : 'uploaded',
    sourceName: source,
    sourcePath: !isUrl ? source : undefined,
    sourceUrl,
    uploadedAt,
    attachedAt: options.epicId ? uploadedAt : undefined,
    target: options.epicId ? { type: 'epic', id: options.epicId } : undefined,
    affectedAreas: options.affectedAreas ?? [],
    confidence: options.sourceType ? 1 : classifySource(source, title, readExtracted(workspaceRoot, files)).confidence,
    files,
    revision: 1,
    contentHash: hashText(readExtracted(workspaceRoot, files) || source),
    revisions: [],
    notes,
  };

  saveMetadata(workspaceRoot, metadata);
  if (options.epicId) { writeEpicSources(workspaceRoot, options.epicId, listEpicUploads(workspaceRoot, options.epicId)); }
  return metadata;
}

export function updateUpload(workspaceRoot: string, uploadId: string, source: string, options: UpdateUploadOptions = {}): IntakeMetadata {
  const metadata = loadUpload(workspaceRoot, uploadId);
  const uploadDir = path.dirname(path.resolve(workspaceRoot, metadata.files.metadata));
  const currentRevision = metadata.revision ?? 1;
  const nextRevision = currentRevision + 1;
  const archivedAt = new Date().toISOString();
  const archiveDir = path.join(uploadDir, 'revisions', `rev-${currentRevision}`);
  fs.mkdirSync(archiveDir, { recursive: true });

  const archivedFiles: IntakeRevision['files'] = {
    metadata: archiveFile(workspaceRoot, metadata.files.metadata, archiveDir, 'metadata.json'),
  };
  if (metadata.files.original) {
    archivedFiles.original = archiveFile(workspaceRoot, metadata.files.original, archiveDir, path.basename(metadata.files.original));
  }
  if (metadata.files.extracted) {
    archivedFiles.extracted = archiveFile(workspaceRoot, metadata.files.extracted, archiveDir, path.basename(metadata.files.extracted));
  }

  const notes = [...metadata.notes, `Revision ${currentRevision} archived at ${archivedAt}.`];
  const files: IntakeMetadata['files'] = { metadata: metadata.files.metadata };
  const isUrl = looksLikeUrl(source) || !!options.sourceUrl;
  const sourceUrl = options.sourceUrl ?? (isUrl ? source : undefined);
  if (!isUrl && fs.existsSync(path.resolve(workspaceRoot, source))) {
    copyLocalSource(workspaceRoot, source, uploadDir, files, notes);
  } else if (!isUrl && fs.existsSync(source)) {
    copyLocalSource(workspaceRoot, source, uploadDir, files, notes);
  } else if (sourceUrl) {
    const urlFile = path.join(uploadDir, 'source.url');
    fs.writeFileSync(urlFile, sourceUrl + '\n', 'utf8');
    files.original = relative(workspaceRoot, urlFile);
    const extracted = path.join(uploadDir, 'extracted.md');
    fs.writeFileSync(extracted, `# ${options.title ?? metadata.title}\n\nSource URL: ${sourceUrl}\n`, 'utf8');
    files.extracted = relative(workspaceRoot, extracted);
    notes.push('URL source stored as reference. Fetch/summarize integration can enrich this later.');
  } else {
    const sourceFile = path.join(uploadDir, 'source.txt');
    fs.writeFileSync(sourceFile, source + '\n', 'utf8');
    files.original = relative(workspaceRoot, sourceFile);
    files.extracted = relative(workspaceRoot, sourceFile);
    notes.push('Inline text source stored as source.txt.');
  }

  const revisedAt = new Date().toISOString();
  const updated: IntakeMetadata = {
    ...metadata,
    title: options.title ?? metadata.title,
    sourceName: source,
    sourcePath: !isUrl ? source : undefined,
    sourceUrl,
    revisedAt,
    status: metadata.target ? 'stale' : 'uploaded',
    contextBuiltAt: undefined,
    files,
    revision: nextRevision,
    contentHash: hashText(readExtracted(workspaceRoot, files) || source),
    revisions: [
      ...(metadata.revisions ?? []),
      {
        revision: currentRevision,
        archivedAt,
        sourceName: metadata.sourceName,
        sourcePath: metadata.sourcePath,
        sourceUrl: metadata.sourceUrl,
        contentHash: metadata.contentHash,
        files: archivedFiles,
      },
    ],
    notes,
  };
  saveMetadata(workspaceRoot, updated);
  if (updated.target) { writeEpicSources(workspaceRoot, updated.target.id, listEpicUploads(workspaceRoot, updated.target.id)); }
  return updated;
}

export function classifyUpload(workspaceRoot: string, uploadId: string): IntakeMetadata {
  const metadata = loadUpload(workspaceRoot, uploadId);
  const result = classifySource(metadata.sourceName, metadata.title, readExtracted(workspaceRoot, metadata.files));
  metadata.sourceType = result.sourceType;
  metadata.confidence = result.confidence;
  metadata.status = metadata.target ? 'attached' : 'classified';
  metadata.classifiedAt = new Date().toISOString();
  if (!metadata.notes.includes(result.reason)) { metadata.notes.push(result.reason); }
  saveMetadata(workspaceRoot, metadata);
  return metadata;
}

export function attachUpload(workspaceRoot: string, uploadId: string, epicId: string): IntakeMetadata {
  const metadata = loadUpload(workspaceRoot, uploadId);
  const now = new Date().toISOString();
  metadata.target = { type: 'epic', id: epicId };
  metadata.usageType = metadata.usageType === 'reference_only' ? 'attach_to_epic' : metadata.usageType;
  metadata.status = 'attached';
  metadata.attachedAt = now;
  saveMetadata(workspaceRoot, metadata);
  writeEpicSources(workspaceRoot, epicId, listEpicUploads(workspaceRoot, epicId));
  return metadata;
}

export function buildContext(workspaceRoot: string, config: Partial<WorkspaceConfig> | null | undefined, epicId: string): BuildContextResult {
  const uploads = listEpicUploads(workspaceRoot, epicId);
  const epicDir = path.join(epicsRoot(workspaceRoot, config), epicId);
  fs.mkdirSync(epicDir, { recursive: true });
  writeEpicSources(workspaceRoot, epicId, uploads);

  const files = [
    writeRequirement(workspaceRoot, epicDir, epicId, uploads),
    writeBusinessContext(workspaceRoot, epicDir, epicId, uploads),
    writeOpenQuestions(epicDir, uploads),
    writeContextPack(epicDir, epicId, uploads),
  ];

  for (const upload of uploads) {
    upload.status = 'context_built';
    upload.contextBuiltAt = new Date().toISOString();
    saveMetadata(workspaceRoot, upload);
  }
  writeEpicSources(workspaceRoot, epicId, listEpicUploads(workspaceRoot, epicId));

  return { epicId, uploadCount: uploads.length, files: files.map((file) => relative(workspaceRoot, file)) };
}

export function prepareEpicFromSource(
  workspaceRoot: string,
  config: Partial<WorkspaceConfig> | null | undefined,
  source: string,
  options: PrepareEpicOptions,
): PrepareEpicResult {
  if (!options.epicId) { throw new Error('epicId is required to prepare an epic context'); }
  const upload = createUpload(workspaceRoot, source, {
    ...options,
    usageType: options.usageType ?? 'attach_to_epic',
  });
  const context = buildContext(workspaceRoot, config, options.epicId);
  const analysisFiles = options.analyze === false
    ? []
    : writeBusinessAnalysisArtifacts(workspaceRoot, config, options.epicId, buildOfflineBusinessAnalysis(workspaceRoot, config, options.epicId));
  const traceability = options.trace === false ? undefined : buildTraceability(workspaceRoot, config, options.epicId);
  const gate = options.gate ? evaluateReadinessGate(workspaceRoot, config, options.epicId, options.minScore ?? 80, options.gateType ?? 'business') : undefined;
  const promoted = options.promote ? promoteEpicKnowledge(workspaceRoot, config, options.epicId, { gate, force: options.forcePromote }) : undefined;
  const files = [
    ...context.files,
    ...analysisFiles,
    ...(traceability?.files ?? []),
    ...(promoted?.files ?? []),
  ];
  files.push(writePreflightReport(workspaceRoot, config, {
    epicId: options.epicId,
    upload,
    context,
    analysisFiles,
    traceability,
    gate,
    promoted,
    files,
  }));
  return { epicId: options.epicId, upload, context, analysisFiles, traceability, gate, promoted, files };
}

export function statusForEpic(workspaceRoot: string, config: Partial<WorkspaceConfig> | null | undefined, epicId: string): {
  epicId: string;
  uploads: IntakeMetadata[];
  freshness: ContextFreshness;
  contextFiles: Array<{ name: string; path: string; exists: boolean }>;
} {
  const epicDir = path.join(epicsRoot(workspaceRoot, config), epicId);
  const names = [
    'REQUIREMENT.md',
    'BUSINESS-CONTEXT.md',
    'OPEN-QUESTIONS.md',
    'CONTEXT-PACK.md',
    'PREFLIGHT.md',
    'sources.json',
    ...Object.values(BUSINESS_ANALYSIS_FILES),
    ...Object.values(TRACEABILITY_FILES),
    'IMPLEMENTATION-NOTES.md',
    'DELIVERY-READINESS.md',
  ];
  return {
    epicId,
    uploads: listEpicUploads(workspaceRoot, epicId),
    freshness: contextFreshness(workspaceRoot, config, epicId),
    contextFiles: names.map((name) => {
      const full = path.join(epicDir, name);
      return { name, path: relative(workspaceRoot, full), exists: fs.existsSync(full) };
    }),
  };
}

export function diffUpload(workspaceRoot: string, uploadId: string): UploadDiffResult {
  const metadata = loadUpload(workspaceRoot, uploadId);
  const latestRevision = metadata.revision ?? 1;
  const previous = [...(metadata.revisions ?? [])].sort((a, b) => b.revision - a.revision)[0];
  const previousText = previous?.files.extracted ? readOptional(path.resolve(workspaceRoot, previous.files.extracted)) : '';
  const currentText = readExtracted(workspaceRoot, metadata.files);
  return {
    uploadId,
    revision: latestRevision,
    previousRevision: previous?.revision ?? null,
    previousFile: previous?.files.extracted ?? null,
    currentFile: metadata.files.extracted ?? null,
    diff: previous ? simpleLineDiff(previousText, currentText) : 'No previous revision available.',
  };
}

export function buildTraceability(
  workspaceRoot: string,
  config: Partial<WorkspaceConfig> | null | undefined,
  epicId: string,
  mode: 'business' | 'delivery' = 'business',
): TraceabilityResult {
  const epicDir = path.join(epicsRoot(workspaceRoot, config), epicId);
  fs.mkdirSync(epicDir, { recursive: true });
  const uploads = listEpicUploads(workspaceRoot, epicId);
  const artifacts = {
    businessRules: readOptional(path.join(epicDir, BUSINESS_ANALYSIS_FILES.businessRules)),
    acceptanceCriteria: readOptional(path.join(epicDir, BUSINESS_ANALYSIS_FILES.acceptanceCriteria)),
    testPlan: readOptional(path.join(epicDir, 'TEST-PLAN.md')),
    testScript: readOptional(path.join(epicDir, 'TEST-SCRIPT.md')),
  };
  const businessRules = extractTraceLines(artifacts.businessRules, ['rule', 'must', 'should', 'cannot', 'shall']);
  const acceptanceCriteria = extractTraceLines(artifacts.acceptanceCriteria, ['given', 'when', 'then', 'acceptance', 'criteria', 'user can']);
  const tests = [
    ...extractTraceLines(artifacts.testPlan, ['test', 'case', 'scenario', 'verify', 'validate']),
    ...extractTraceLines(artifacts.testScript, ['step', 'expected', 'scenario', 'pass', 'fail']),
  ];

  const items = uploads.flatMap((upload, uploadIdx) =>
    extractRequirements(readExtracted(workspaceRoot, upload.files), upload, uploadIdx)
      .map((req, reqIdx) => {
        const matchedRules = matchLines(req.text, businessRules);
        const matchedAc = matchLines(req.text, acceptanceCriteria);
        const matchedTests = mode === 'delivery' ? matchLines(req.text, tests) : [];
        return {
          id: `REQ-${String(uploadIdx + 1).padStart(2, '0')}-${String(reqIdx + 1).padStart(2, '0')}`,
          text: req.text,
          source: upload.id,
          sourceType: upload.sourceType,
          area: req.area || upload.affectedAreas[0] || 'unknown',
          businessRules: matchedRules,
          acceptanceCriteria: matchedAc,
          tests: matchedTests,
          status: traceStatus(matchedRules, matchedAc, matchedTests, mode),
        } satisfies TraceItem;
      }),
  );

  const readiness = summarizeReadiness(items, uploads, artifacts, mode);
  const jsonFile = path.join(epicDir, TRACEABILITY_FILES.json);
  const mdFile = path.join(epicDir, TRACEABILITY_FILES.markdown);
  const readinessFile = path.join(epicDir, mode === 'business' ? TRACEABILITY_FILES.businessReadiness : TRACEABILITY_FILES.readiness);
  const compatibilityReadinessFile = path.join(epicDir, TRACEABILITY_FILES.readiness);
  fs.writeFileSync(jsonFile, JSON.stringify({ epicId, mode, readiness, items }, null, 2) + '\n', 'utf8');
  fs.writeFileSync(mdFile, renderTraceabilityMarkdown(epicId, mode, readiness, items), 'utf8');
  fs.writeFileSync(readinessFile, renderReadinessMarkdown(epicId, mode, readiness, 80), 'utf8');
  if (mode === 'business') { fs.writeFileSync(compatibilityReadinessFile, renderReadinessMarkdown(epicId, mode, readiness, 80), 'utf8'); }
  return {
    epicId,
    mode,
    readiness,
    items,
    files: [jsonFile, mdFile, readinessFile].map((file) => relative(workspaceRoot, file)),
  };
}

export function evaluateReadinessGate(
  workspaceRoot: string,
  config: Partial<WorkspaceConfig> | null | undefined,
  epicId: string,
  minScore = 80,
  mode: 'business' | 'delivery' = 'business',
): ReadinessGateResult {
  const traceability = buildTraceability(workspaceRoot, config, epicId, mode);
  const blockers = [
    ...traceability.readiness.blockers,
    ...(traceability.readiness.score < minScore ? [`Readiness score ${traceability.readiness.score}% is below required ${minScore}%.`] : []),
  ];
  writeGateReadinessFile(workspaceRoot, config, epicId, mode, traceability.readiness, minScore);
  return {
    epicId,
    mode,
    ok: blockers.length === 0,
    minScore,
    score: traceability.readiness.score,
    blockers,
    traceability,
  };
}

export function readEpicContext(workspaceRoot: string, config: Partial<WorkspaceConfig> | null | undefined, epicId: string): EpicContextSnapshot {
  const epicDir = path.join(epicsRoot(workspaceRoot, config), epicId);
  return {
    requirement: readOptional(path.join(epicDir, 'REQUIREMENT.md')),
    businessContext: [
      readOptional(path.join(epicDir, 'BUSINESS-CONTEXT.md')),
      readKnowledgeContext(workspaceRoot),
    ].filter(Boolean).join('\n\n'),
    openQuestions: readOptional(path.join(epicDir, 'OPEN-QUESTIONS.md')),
    contextPack: readOptional(path.join(epicDir, 'CONTEXT-PACK.md')),
    sources: readOptional(path.join(epicDir, 'sources.json')),
  };
}

export function promoteEpicKnowledge(
  workspaceRoot: string,
  config: Partial<WorkspaceConfig> | null | undefined,
  epicId: string,
  options: { gate?: ReadinessGateResult; force?: boolean } = {},
): PromoteKnowledgeResult {
  const gate = options.gate ?? evaluateReadinessGate(workspaceRoot, config, epicId, 80, 'business');
  if (!options.force && !gate.ok) {
    throw new Error(`Cannot promote ${epicId}: business readiness gate failed (${gate.score}%). Use --force to override.`);
  }
  const kbRoot = knowledgeRoot(workspaceRoot);
  const epicDir = path.join(epicsRoot(workspaceRoot, config), epicId);
  fs.mkdirSync(kbRoot, { recursive: true });
  const now = new Date().toISOString();
  const sourceIndexPath = path.join(kbRoot, KNOWLEDGE_FILES.sourceIndex);
  const sourceIndex = readSourceIndex(sourceIndexPath);
  const files: string[] = [];

  files.push(upsertKnowledgeSection(
    workspaceRoot,
    path.join(kbRoot, KNOWLEDGE_FILES.core),
    epicId,
    [
      `Promoted at: ${now}`,
      '',
      '## Implementation Brief',
      readOptional(path.join(epicDir, BUSINESS_ANALYSIS_FILES.implementationBrief)).trim() || '_No implementation brief available._',
      '',
      '## Business Context',
      readOptional(path.join(epicDir, 'BUSINESS-CONTEXT.md')).trim() || '_No business context available._',
    ].join('\n'),
  ));
  files.push(upsertKnowledgeSection(
    workspaceRoot,
    path.join(kbRoot, KNOWLEDGE_FILES.domain),
    epicId,
    readOptional(path.join(epicDir, BUSINESS_ANALYSIS_FILES.domainModel)).trim() || '_No domain model available._',
  ));
  files.push(upsertKnowledgeSection(
    workspaceRoot,
    path.join(kbRoot, KNOWLEDGE_FILES.rules),
    epicId,
    readOptional(path.join(epicDir, BUSINESS_ANALYSIS_FILES.businessRules)).trim() || '_No business rules available._',
  ));
  files.push(upsertKnowledgeSection(
    workspaceRoot,
    path.join(kbRoot, KNOWLEDGE_FILES.glossary),
    epicId,
    inferGlossary(readOptional(path.join(epicDir, BUSINESS_ANALYSIS_FILES.domainModel))),
  ));
  files.push(upsertKnowledgeSection(
    workspaceRoot,
    path.join(kbRoot, KNOWLEDGE_FILES.decisions),
    epicId,
    [
      `- ${now}: Promoted business knowledge from ${epicId}.`,
      `- Source artifacts: docs/epics/${epicId}/IMPLEMENTATION-BRIEF.md, DOMAIN-MODEL.md, BUSINESS-RULES.md`,
    ].join('\n'),
  ));

  sourceIndex[epicId] = {
    promotedAt: now,
    artifacts: [
      `docs/epics/${epicId}/${BUSINESS_ANALYSIS_FILES.implementationBrief}`,
      `docs/epics/${epicId}/${BUSINESS_ANALYSIS_FILES.domainModel}`,
      `docs/epics/${epicId}/${BUSINESS_ANALYSIS_FILES.businessRules}`,
    ],
  };
  fs.writeFileSync(sourceIndexPath, JSON.stringify(sourceIndex, null, 2) + '\n', 'utf8');
  files.push(relative(workspaceRoot, sourceIndexPath));
  return { epicId, files };
}

export function knowledgeStatus(workspaceRoot: string): KnowledgeBaseStatus {
  const root = knowledgeRoot(workspaceRoot);
  const names = Object.values(KNOWLEDGE_FILES);
  return {
    root: relative(workspaceRoot, root),
    files: names.map((name) => {
      const full = path.join(root, name);
      return { name, path: relative(workspaceRoot, full), exists: fs.existsSync(full) };
    }),
  };
}

function writePreflightReport(
  workspaceRoot: string,
  config: Partial<WorkspaceConfig> | null | undefined,
  result: Omit<PrepareEpicResult, 'files'> & { files: string[] },
): string {
  const epicDir = path.join(epicsRoot(workspaceRoot, config), result.epicId);
  fs.mkdirSync(epicDir, { recursive: true });
  const file = path.join(epicDir, 'PREFLIGHT.md');
  const lines = [
    `# Intake Preflight - ${result.epicId}`,
    '',
    `- Prepared at: ${new Date().toISOString()}`,
    `- Upload: ${result.upload.id}`,
    `- Source type: ${result.upload.sourceType}`,
    `- Revision: ${result.upload.revision ?? 1}`,
    `- Context files: ${result.context.files.length}`,
    `- BA analysis: ${result.analysisFiles.length ? 'written' : 'skipped'}`,
    `- Traceability: ${result.traceability ? `${result.traceability.readiness.score}%` : 'skipped'}`,
    `- Gate: ${result.gate ? (result.gate.ok ? 'PASS' : 'FAIL') : 'skipped'}`,
    `- Promoted: ${result.promoted ? 'yes' : 'no'}`,
    '',
    '## Blockers',
    result.gate?.blockers.length ? result.gate.blockers.map((blocker) => `- ${blocker}`).join('\n') : '- None recorded.',
    '',
    '## Files',
    ...result.files.map((item) => `- ${item}`),
  ];
  fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return relative(workspaceRoot, file);
}

export function buildOfflineBusinessAnalysis(workspaceRoot: string, config: Partial<WorkspaceConfig> | null | undefined, epicId: string): BusinessAnalysisArtifacts {
  const context = readEpicContext(workspaceRoot, config, epicId);
  const uploads = listEpicUploads(workspaceRoot, epicId);
  const areas = [...new Set(uploads.flatMap((upload) => upload.affectedAreas))].sort();
  const sourceList = uploads.map((upload) => `- ${upload.title} (${upload.sourceType}, ${upload.id})`).join('\n') || '- No attached sources.';
  const scope = areas.length ? areas.join(', ') : 'unknown';
  return {
    domainModel: [
      `# Domain Model - ${epicId}`,
      '',
      '## Source Inputs',
      sourceList,
      '',
      '## Affected Domains',
      scope,
      '',
      '## Candidate Actors',
      '- End user / customer',
      '- Internal operator or support user, if referenced by source docs',
      '- External service or integration, if referenced by source docs',
      '',
      '## Candidate Business Objects',
      '- Requirement source',
      '- Epic context pack',
      '- Acceptance criterion',
      '- Business rule',
      '',
      '## Lifecycle Notes',
      'This offline draft preserves known source signals. Run AI analysis to refine actors, objects, states, and transitions.',
    ].join('\n'),
    businessRules: [
      `# Business Rules - ${epicId}`,
      '',
      '## Confirmed Rules',
      '- Source documents must be traceable through docs/epics/<id>/sources.json.',
      '- Implementation should not start while open questions contain blockers.',
      '',
      '## Candidate Rules From Requirement',
      excerptBullets(context.requirement),
      '',
      '## Rule Gaps',
      '- Confirm priority, exceptions, and owner for each inferred rule.',
    ].join('\n'),
    acceptanceCriteria: [
      `# Acceptance Criteria - ${epicId}`,
      '',
      '## Draft Criteria',
      '- Given requirement sources are attached, when context is built, then AgentFlow writes requirement, business context, open questions, and context pack artifacts.',
      '- Given context artifacts exist, when BA analysis runs, then domain model, business rules, acceptance criteria, gap analysis, and implementation brief are produced.',
      '',
      '## Source-Derived Signals',
      excerptBullets(context.requirement),
    ].join('\n'),
    gapAnalysis: [
      `# Gap Analysis - ${epicId}`,
      '',
      '## Missing Or Weak Inputs',
      context.openQuestions.trim() || '- No open question artifact found.',
      '',
      '## Risks',
      '- Source classification is heuristic unless validated by BA/PM.',
      '- Non-text uploads require extraction before full analysis.',
      '',
      '## Decision Needed',
      '- Confirm whether the current source set is sufficient for SDLC planning.',
    ].join('\n'),
    implementationBrief: [
      `# Implementation Brief - ${epicId}`,
      '',
      '## Objective',
      firstMeaningfulLine(context.requirement) || 'Implement the epic based on attached business sources.',
      '',
      '## Inputs',
      '- docs/epics/{epic}/REQUIREMENT.md',
      '- docs/epics/{epic}/BUSINESS-CONTEXT.md',
      '- docs/epics/{epic}/BUSINESS-RULES.md',
      '- docs/epics/{epic}/ACCEPTANCE-CRITERIA.md',
      '',
      '## Readiness',
      'Offline draft generated. Run AI analysis or BA review before implementation if business impact is high.',
    ].join('\n'),
  };
}

export function writeBusinessAnalysisArtifacts(
  workspaceRoot: string,
  config: Partial<WorkspaceConfig> | null | undefined,
  epicId: string,
  artifacts: BusinessAnalysisArtifacts,
): string[] {
  const epicDir = path.join(epicsRoot(workspaceRoot, config), epicId);
  fs.mkdirSync(epicDir, { recursive: true });
  const entries: Array<[keyof BusinessAnalysisArtifacts, string]> = [
    ['domainModel', BUSINESS_ANALYSIS_FILES.domainModel],
    ['businessRules', BUSINESS_ANALYSIS_FILES.businessRules],
    ['acceptanceCriteria', BUSINESS_ANALYSIS_FILES.acceptanceCriteria],
    ['gapAnalysis', BUSINESS_ANALYSIS_FILES.gapAnalysis],
    ['implementationBrief', BUSINESS_ANALYSIS_FILES.implementationBrief],
  ];
  return entries.map(([key, fileName]) => {
    const full = path.join(epicDir, fileName);
    const content = artifacts[key].trim();
    fs.writeFileSync(full, `${content}\n`, 'utf8');
    return relative(workspaceRoot, full);
  });
}

export function listUploads(workspaceRoot: string): IntakeMetadata[] {
  const root = intakeRoot(workspaceRoot);
  if (!fs.existsSync(root)) { return []; }
  const dates = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  const uploads: IntakeMetadata[] = [];
  for (const date of dates) {
    const dateDir = path.join(root, date.name);
    for (const entry of fs.readdirSync(dateDir, { withFileTypes: true }).filter((item) => item.isDirectory())) {
      const file = path.join(dateDir, entry.name, 'metadata.json');
      if (!fs.existsSync(file)) { continue; }
      uploads.push(readMetadata(file));
    }
  }
  return uploads.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export function loadUpload(workspaceRoot: string, uploadId: string): IntakeMetadata {
  const found = listUploads(workspaceRoot).find((upload) => upload.id === uploadId);
  if (!found) { throw new Error(`Upload "${uploadId}" not found.`); }
  return found;
}

function intakeRoot(workspaceRoot: string): string {
  return path.join(workspaceRoot, 'docs', 'uploads');
}

function knowledgeRoot(workspaceRoot: string): string {
  return path.join(workspaceRoot, 'docs', 'business');
}

function readKnowledgeContext(workspaceRoot: string): string {
  const root = knowledgeRoot(workspaceRoot);
  const parts = [
    [KNOWLEDGE_FILES.core, 'Core Business'],
    [KNOWLEDGE_FILES.domain, 'Domain Model'],
    [KNOWLEDGE_FILES.rules, 'Business Rules'],
    [KNOWLEDGE_FILES.glossary, 'Glossary'],
  ] as const;
  return parts
    .map(([file, title]) => {
      const content = readOptional(path.join(root, file)).trim();
      return content ? `### ${title}\n\n${content}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
}

function upsertKnowledgeSection(workspaceRoot: string, file: string, epicId: string, content: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const existing = readOptional(file);
  const start = `<!-- agentflow:${epicId}:start -->`;
  const end = `<!-- agentflow:${epicId}:end -->`;
  const section = [
    start,
    `## ${epicId}`,
    '',
    content.trim() || '_No content._',
    end,
  ].join('\n') + '\n';
  const next = existing.includes(start) && existing.includes(end)
    ? existing.replace(new RegExp(`${escapeRegExp(start)}[\\s\\S]*?${escapeRegExp(end)}\\n?`, 'm'), section)
    : `${existing.trim() ? `${existing.trim()}\n\n` : `# ${path.basename(file, '.md').replace(/-/g, ' ')}\n\n`}${section}`;
  fs.writeFileSync(file, next.endsWith('\n') ? next : `${next}\n`, 'utf8');
  return relative(workspaceRoot, file);
}

function readSourceIndex(file: string): Record<string, unknown> {
  if (!fs.existsSync(file)) { return {}; }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function inferGlossary(domainModel: string): string {
  const terms = [...new Set(domainModel.split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-*]\s+/, ''))
    .filter((line) => line.length >= 3 && line.length <= 80)
    .filter((line) => /^[A-Z][A-Za-z0-9 /_-]+/.test(line))
    .slice(0, 20))];
  return terms.length
    ? terms.map((term) => `- ${term}: Confirm meaning and ownership.`).join('\n')
    : '- No glossary terms inferred. Add domain terms after BA review.';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function saveMetadata(workspaceRoot: string, metadata: IntakeMetadata): void {
  const full = path.resolve(workspaceRoot, metadata.files.metadata);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, JSON.stringify(metadata, null, 2) + '\n', 'utf8');
}

function readMetadata(file: string): IntakeMetadata {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as IntakeMetadata;
}

function archiveFile(workspaceRoot: string, relPath: string, archiveDir: string, fileName: string): string {
  const source = path.resolve(workspaceRoot, relPath);
  const target = path.join(archiveDir, fileName);
  if (fs.existsSync(source)) { fs.copyFileSync(source, target); }
  return relative(workspaceRoot, target);
}

function listEpicUploads(workspaceRoot: string, epicId: string): IntakeMetadata[] {
  return listUploads(workspaceRoot)
    .filter((upload) => upload.target?.type === 'epic' && upload.target.id === epicId)
    .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
}

function writeEpicSources(workspaceRoot: string, epicId: string, uploads: IntakeMetadata[]): void {
  const epicDir = path.join(workspaceRoot, 'docs', 'epics', epicId);
  fs.mkdirSync(epicDir, { recursive: true });
  const sources = uploads.map((upload) => ({
    id: upload.id,
    title: upload.title,
    sourceType: upload.sourceType,
    usageType: upload.usageType,
    status: upload.status,
    revision: upload.revision ?? 1,
    contentHash: upload.contentHash,
    revisedAt: upload.revisedAt,
    contextBuiltAt: upload.contextBuiltAt,
    affectedAreas: upload.affectedAreas,
    metadata: upload.files.metadata,
    extracted: upload.files.extracted,
    sourceUrl: upload.sourceUrl,
  }));
  fs.writeFileSync(path.join(epicDir, 'sources.json'), JSON.stringify(sources, null, 2) + '\n', 'utf8');
}

function contextFreshness(workspaceRoot: string, config: Partial<WorkspaceConfig> | null | undefined, epicId: string): ContextFreshness {
  const uploads = listEpicUploads(workspaceRoot, epicId);
  const epicDir = path.join(epicsRoot(workspaceRoot, config), epicId);
  const contextFiles = ['REQUIREMENT.md', 'BUSINESS-CONTEXT.md', 'OPEN-QUESTIONS.md', 'CONTEXT-PACK.md']
    .map((name) => path.join(epicDir, name));
  const reasons: string[] = [];
  const sourceTimes = uploads.map((upload) => upload.revisedAt ?? upload.uploadedAt).filter(Boolean).sort();
  const latestSourceAt = sourceTimes.length ? sourceTimes[sourceTimes.length - 1] : null;
  const contextTimes = contextFiles
    .filter((file) => fs.existsSync(file))
    .map((file) => fs.statSync(file).mtime.toISOString())
    .sort();
  const contextBuiltAt = contextTimes.length === contextFiles.length ? contextTimes[0] : null;
  for (const file of contextFiles) {
    if (!fs.existsSync(file)) { reasons.push(`Missing context file: ${relative(workspaceRoot, file)}`); }
  }
  for (const upload of uploads) {
    if (upload.status === 'stale') { reasons.push(`Upload ${upload.id} has a newer revision than generated context.`); }
    if (upload.contextBuiltAt && upload.revisedAt && upload.revisedAt > upload.contextBuiltAt) {
      reasons.push(`Upload ${upload.id} was revised after context build.`);
    }
  }
  if (latestSourceAt && contextBuiltAt && latestSourceAt > contextBuiltAt) {
    reasons.push('At least one source is newer than the generated context files.');
  }
  return { stale: reasons.length > 0, reasons, latestSourceAt, contextBuiltAt };
}

function writeRequirement(workspaceRoot: string, epicDir: string, epicId: string, uploads: IntakeMetadata[]): string {
  const file = path.join(epicDir, 'REQUIREMENT.md');
  const sections = uploads.map((upload) => {
    const body = readExtracted(workspaceRoot, upload.files).trim();
    return [
      `## ${upload.title}`,
      '',
      `- Upload ID: ${upload.id}`,
      `- Type: ${upload.sourceType}`,
      `- Usage: ${upload.usageType}`,
      `- Areas: ${upload.affectedAreas.length ? upload.affectedAreas.join(', ') : 'unknown'}`,
      upload.sourceUrl ? `- Source URL: ${upload.sourceUrl}` : undefined,
      '',
      body || '_No extracted text available yet._',
    ].filter(Boolean).join('\n');
  });
  fs.writeFileSync(file, [`# Requirement - ${epicId}`, '', ...sections].join('\n\n') + '\n', 'utf8');
  return file;
}

function writeBusinessContext(workspaceRoot: string, epicDir: string, epicId: string, uploads: IntakeMetadata[]): string {
  const file = path.join(epicDir, 'BUSINESS-CONTEXT.md');
  const typeCounts = countBy(uploads.map((upload) => upload.sourceType));
  const areas = [...new Set(uploads.flatMap((upload) => upload.affectedAreas))].sort();
  const knowledge = readKnowledgeContext(workspaceRoot);
  const sections = [
    `# Business Context - ${epicId}`,
    '',
    '## Workspace Core Business Knowledge',
    '',
    knowledge || '_No workspace-level business knowledge promoted yet._',
    '',
    '## Source Coverage',
    '',
    uploads.length ? Object.entries(typeCounts).map(([type, count]) => `- ${type}: ${count}`).join('\n') : '- No sources attached.',
    '',
    '## Affected Areas',
    '',
    areas.length ? areas.map((area) => `- ${area}`).join('\n') : '- Unknown. Add --affected when uploading source documents.',
    '',
    '## Business Signals',
    '',
    ...uploads.map((upload) => summarizeSignals(workspaceRoot, upload)),
  ];
  fs.writeFileSync(file, sections.join('\n') + '\n', 'utf8');
  return file;
}

function writeOpenQuestions(epicDir: string, uploads: IntakeMetadata[]): string {
  const file = path.join(epicDir, 'OPEN-QUESTIONS.md');
  const questions = [
    '# Open Questions',
    '',
    uploads.length ? '' : '- Which requirement, Jira ticket, Confluence page, or PRD should this epic use as source of truth?',
    ...uploads.flatMap((upload) => defaultQuestions(upload)),
  ].filter((line) => line !== null);
  fs.writeFileSync(file, questions.join('\n') + '\n', 'utf8');
  return file;
}

function writeContextPack(epicDir: string, epicId: string, uploads: IntakeMetadata[]): string {
  const file = path.join(epicDir, 'CONTEXT-PACK.md');
  const lines = [
    `# Context Pack - ${epicId}`,
    '',
    '## Inputs For AgentFlow Pipeline',
    '',
    `- requirement: docs/epics/${epicId}/REQUIREMENT.md`,
    `- business_context: docs/epics/${epicId}/BUSINESS-CONTEXT.md`,
    `- open_questions: docs/epics/${epicId}/OPEN-QUESTIONS.md`,
    `- sources: docs/epics/${epicId}/sources.json`,
    '- core_business: docs/business/CORE-BUSINESS.md',
    '- domain_model: docs/business/DOMAIN-MODEL.md',
    '- business_rules: docs/business/BUSINESS-RULES.md',
    '',
    '## Source Priority',
    '',
    ...uploads.map((upload, index) => `${index + 1}. ${upload.title} (${upload.sourceType}, ${upload.id})`),
  ];
  fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return file;
}

function copyLocalSource(workspaceRoot: string, source: string, dir: string, files: IntakeMetadata['files'], notes: string[]): void {
  const sourcePath = fs.existsSync(path.resolve(workspaceRoot, source)) ? path.resolve(workspaceRoot, source) : path.resolve(source);
  const ext = path.extname(sourcePath);
  const original = path.join(dir, `original${ext || '.txt'}`);
  fs.copyFileSync(sourcePath, original);
  files.original = relative(workspaceRoot, original);

  if (TEXT_EXTENSIONS.has(ext.toLowerCase())) {
    const extracted = path.join(dir, 'extracted.md');
    fs.copyFileSync(sourcePath, extracted);
    files.extracted = relative(workspaceRoot, extracted);
  } else {
    notes.push(`Original file is ${ext || 'binary'}; extracted text is not available yet.`);
  }
}

function hashText(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function readIfText(workspaceRoot: string, source: string): string {
  const resolved = fs.existsSync(path.resolve(workspaceRoot, source)) ? path.resolve(workspaceRoot, source) : path.resolve(source);
  const full = fs.existsSync(resolved) ? resolved : '';
  if (!full || !TEXT_EXTENSIONS.has(path.extname(full).toLowerCase())) { return ''; }
  try {
    return fs.readFileSync(full, 'utf8').slice(0, 12000);
  } catch {
    return '';
  }
}

function readExtracted(workspaceRoot: string, files: IntakeMetadata['files']): string {
  if (!files.extracted) { return ''; }
  const full = path.resolve(workspaceRoot, files.extracted);
  if (!fs.existsSync(full)) { return ''; }
  try {
    return fs.readFileSync(full, 'utf8').slice(0, 20000);
  } catch {
    return '';
  }
}

function readOptional(file: string): string {
  if (!fs.existsSync(file)) { return ''; }
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function excerptBullets(text: string): string {
  const lines = text.split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .slice(0, 8);
  return lines.length ? lines.map((line) => `- ${line.replace(/^-+\s*/, '')}`).join('\n') : '- No source text available.';
}

function firstMeaningfulLine(text: string): string {
  return text.split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith('#') && !line.startsWith('-')) ?? '';
}

function classifySource(source: string, title: string, text: string): { sourceType: IntakeSourceType; confidence: number; reason: string } {
  const haystack = `${source}\n${title}\n${text}`.toLowerCase();
  if (matches(haystack, ['jira', 'ticket', 'story', 'acceptance criteria', 'assignee', 'sprint'])) {
    return { sourceType: 'jira_ticket', confidence: 0.82, reason: 'Classified by Jira/story keywords.' };
  }
  if (matches(haystack, ['confluence', 'space key', 'page id'])) {
    return { sourceType: 'confluence_spec', confidence: 0.78, reason: 'Classified by Confluence keywords.' };
  }
  if (matches(haystack, ['prd', 'product requirement', 'success metric', 'business goal'])) {
    return { sourceType: 'prd', confidence: 0.8, reason: 'Classified by product requirement keywords.' };
  }
  if (matches(haystack, ['business rule', 'policy', 'eligibility', 'must not', 'constraint'])) {
    return { sourceType: 'business_rule', confidence: 0.75, reason: 'Classified by business rule keywords.' };
  }
  if (matches(haystack, ['workflow', 'user journey', 'process flow', 'swimlane'])) {
    return { sourceType: 'workflow', confidence: 0.72, reason: 'Classified by workflow keywords.' };
  }
  if (matches(haystack, ['openapi', 'swagger', 'endpoint', 'request body', 'response schema'])) {
    return { sourceType: 'api_spec', confidence: 0.82, reason: 'Classified by API keywords.' };
  }
  if (matches(haystack, ['test case', 'test plan', 'regression', 'qa', 'expected result'])) {
    return { sourceType: 'qa_doc', confidence: 0.8, reason: 'Classified by QA keywords.' };
  }
  return { sourceType: 'unknown', confidence: 0.25, reason: 'No strong document type signal found.' };
}

function summarizeSignals(workspaceRoot: string, upload: IntakeMetadata): string {
  const text = readExtracted(workspaceRoot, upload.files).replace(/\s+/g, ' ').trim();
  const excerpt = text.length > 360 ? `${text.slice(0, 360)}...` : text;
  return [
    `### ${upload.title}`,
    '',
    `- Type: ${upload.sourceType}`,
    `- Confidence: ${upload.confidence}`,
    `- Areas: ${upload.affectedAreas.length ? upload.affectedAreas.join(', ') : 'unknown'}`,
    `- Signal: ${excerpt || 'No extracted text available.'}`,
    '',
  ].join('\n');
}

function defaultQuestions(upload: IntakeMetadata): string[] {
  const questions: string[] = [];
  if (upload.sourceType === 'unknown') {
    questions.push(`- ${upload.id}: What source type is this document?`);
  }
  if (!upload.affectedAreas.length) {
    questions.push(`- ${upload.id}: Which product/domain areas are affected?`);
  }
  if (!upload.files.extracted) {
    questions.push(`- ${upload.id}: Should this binary/non-text source be converted to text before implementation?`);
  }
  return questions;
}

function extractRequirements(text: string, upload: IntakeMetadata, uploadIdx: number): Array<{ text: string; area: string }> {
  const lines = text.split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.replace(/^[-*]\s+/, '').replace(/^\d+[.)]\s+/, '').trim())
    .filter((line) => line.length >= 12);
  const requirementSignals = lines.filter((line) => /acceptance|criteria|user can|must|should|shall|business goal|requirement|expected|given|when|then/i.test(line));
  const selected = requirementSignals.length ? requirementSignals : lines.slice(0, 8);
  return selected.map((line, idx) => ({
    text: line,
    area: upload.affectedAreas[idx % Math.max(1, upload.affectedAreas.length)] ?? upload.affectedAreas[0] ?? `source-${uploadIdx + 1}`,
  }));
}

function extractTraceLines(text: string, keywords: string[]): string[] {
  return text.split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.replace(/^[-*]\s+/, '').replace(/^\d+[.)]\s+/, '').trim())
    .filter((line) => line.length >= 10)
    .filter((line) => keywords.some((keyword) => line.toLowerCase().includes(keyword)))
    .slice(0, 80);
}

function matchLines(requirement: string, candidates: string[]): string[] {
  if (!candidates.length) { return []; }
  const reqTokens = meaningfulTokens(requirement);
  return candidates
    .map((candidate) => ({ candidate, score: overlapScore(reqTokens, meaningfulTokens(candidate)) }))
    .filter((item) => item.score >= 0.12)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((item) => item.candidate);
}

function meaningfulTokens(value: string): Set<string> {
  const stop = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'then', 'when', 'user', 'users', 'can', 'must', 'should', 'shall', 'source']);
  return new Set(value.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length > 2 && !stop.has(token)));
}

function overlapScore(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) { return 0; }
  let overlap = 0;
  for (const token of a) {
    if (b.has(token)) { overlap++; }
  }
  return overlap / Math.max(a.size, b.size);
}

function traceStatus(rules: string[], ac: string[], tests: string[], mode: 'business' | 'delivery'): TraceItem['status'] {
  if (!ac.length) { return 'needs_ac'; }
  if (!rules.length) { return 'needs_rule'; }
  if (mode === 'business') { return 'ready'; }
  if (!tests.length) { return 'needs_test'; }
  return 'ready';
}

function summarizeReadiness(
  items: TraceItem[],
  uploads: IntakeMetadata[],
  artifacts: { businessRules: string; acceptanceCriteria: string; testPlan: string; testScript: string },
  mode: 'business' | 'delivery',
): TraceabilityResult['readiness'] {
  const ready = items.filter((item) => item.status === 'ready').length;
  const needsAc = items.filter((item) => item.status === 'needs_ac').length;
  const needsRule = items.filter((item) => item.status === 'needs_rule').length;
  const needsTest = items.filter((item) => item.status === 'needs_test').length;
  const blockers: string[] = [];
  if (!uploads.length) { blockers.push('No source uploads attached to this epic.'); }
  if (!items.length) { blockers.push('No requirement-like statements were extracted.'); }
  if (!artifacts.businessRules.trim()) { blockers.push('BUSINESS-RULES.md is missing or empty.'); }
  if (!artifacts.acceptanceCriteria.trim()) { blockers.push('ACCEPTANCE-CRITERIA.md is missing or empty.'); }
  if (mode === 'delivery' && !artifacts.testPlan.trim() && !artifacts.testScript.trim()) { blockers.push('No TEST-PLAN.md or TEST-SCRIPT.md found yet.'); }
  return {
    score: items.length ? Math.round((ready / items.length) * 100) : 0,
    total: items.length,
    ready,
    needsAc,
    needsRule,
    needsTest,
    blockers,
  };
}

function renderTraceabilityMarkdown(epicId: string, mode: 'business' | 'delivery', readiness: TraceabilityResult['readiness'], items: TraceItem[]): string {
  const lines = [
    `# Traceability Matrix - ${epicId}`,
    '',
    `Mode: ${mode}`,
    '',
    `Readiness score: ${readiness.score}% (${readiness.ready}/${readiness.total} ready)`,
    '',
    '| ID | Status | Area | Source | Requirement | Rules | AC | Tests |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...items.map((item) => [
      item.id,
      item.status,
      item.area,
      item.source,
      compactCell(item.text),
      String(item.businessRules.length),
      String(item.acceptanceCriteria.length),
      String(item.tests.length),
    ].map(markdownCell).join(' | ')).map((row) => `| ${row} |`),
  ];
  return lines.join('\n') + '\n';
}

function writeGateReadinessFile(
  workspaceRoot: string,
  config: Partial<WorkspaceConfig> | null | undefined,
  epicId: string,
  mode: 'business' | 'delivery',
  readiness: TraceabilityResult['readiness'],
  minScore: number,
): void {
  const epicDir = path.join(epicsRoot(workspaceRoot, config), epicId);
  const file = path.join(epicDir, mode === 'business' ? TRACEABILITY_FILES.businessReadiness : TRACEABILITY_FILES.readiness);
  fs.writeFileSync(file, renderReadinessMarkdown(epicId, mode, readiness, minScore), 'utf8');
  if (mode === 'business') {
    fs.writeFileSync(path.join(epicDir, TRACEABILITY_FILES.readiness), renderReadinessMarkdown(epicId, mode, readiness, minScore), 'utf8');
  }
}

function renderReadinessMarkdown(epicId: string, mode: 'business' | 'delivery', readiness: TraceabilityResult['readiness'], minScore: number): string {
  return [
    `# Readiness Check - ${epicId}`,
    '',
    `- Mode: ${mode}`,
    `- Score: ${readiness.score}%`,
    `- Required score: ${minScore}%`,
    `- Total requirements: ${readiness.total}`,
    `- Ready: ${readiness.ready}`,
    `- Missing acceptance criteria: ${readiness.needsAc}`,
    `- Missing business rule mapping: ${readiness.needsRule}`,
    `- Missing test mapping: ${readiness.needsTest}`,
    '',
    '## Blockers',
    readiness.blockers.length ? readiness.blockers.map((item) => `- ${item}`).join('\n') : '- None detected.',
    '',
    '## Gate',
    readiness.blockers.length || readiness.score < minScore ? 'NOT_READY' : 'READY',
  ].join('\n') + '\n';
}

function simpleLineDiff(before: string, after: string): string {
  const a = before.split('\n');
  const b = after.split('\n');
  const max = Math.max(a.length, b.length);
  const lines: string[] = [];
  for (let i = 0; i < max; i++) {
    if (a[i] === b[i]) {
      lines.push(`  ${a[i] ?? ''}`);
    } else {
      if (a[i] !== undefined) { lines.push(`- ${a[i]}`); }
      if (b[i] !== undefined) { lines.push(`+ ${b[i]}`); }
    }
  }
  return lines.join('\n');
}

function compactCell(value: string): string {
  return value.length > 120 ? `${value.slice(0, 117)}...` : value;
}

function markdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function inferTitle(source: string): string {
  if (looksLikeUrl(source)) {
    const last = source.split('/').filter(Boolean).pop() ?? source;
    return decodeURIComponent(last).replace(/[-_]+/g, ' ');
  }
  const parsed = path.basename(source);
  return parsed.replace(path.extname(parsed), '').replace(/[-_]+/g, ' ') || 'intake source';
}

function makeUploadId(date: Date, title: string): string {
  const stamp = date.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'source';
  return `upload-${stamp}-${slug}`;
}

function looksLikeUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function matches(value: string, needles: string[]): boolean {
  return needles.some((needle) => value.includes(needle));
}

function countBy(values: string[]): Record<string, number> {
  return values.reduce<Record<string, number>>((acc, value) => {
    acc[value] = (acc[value] ?? 0) + 1;
    return acc;
  }, {});
}

function relative(workspaceRoot: string, fullPath: string): string {
  return path.relative(workspaceRoot, fullPath).replace(/\\/g, '/');
}
