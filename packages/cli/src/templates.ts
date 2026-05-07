export interface PipelineTemplate {
  id: string;
  description: string;
  skills: Array<{ id: string; path: string; content: string }>;
  assets?: Array<{ path: string; content: string }>;
  agents: Array<Record<string, unknown>>;
  pipeline: Record<string, unknown>;
}

const REVIEW_SKILL = `# Code Review

Review the current changes for correctness, risk, and missing tests. Produce a concise report.
`;

const FIX_SKILL = `# Test Fix

Use the test report to identify failing behavior and propose or apply the smallest targeted fix.
`;

const DOCS_SKILL = `# Docs Update

Inspect code and update user-facing documentation for changed behavior.
`;

const RELEASE_SKILL = `# Release Check

Verify release readiness: tests, docs, risk, and unresolved blockers.
`;

const SDLC_SKILLS: Array<{ id: string; title: string; body: string }> = [
  {
    id: 'business-analyst',
    title: 'Business Analyst Context Analysis',
    body: `You are a senior Business Analyst and Product Manager. Analyze docs/epics/{epic}/REQUIREMENT.md, BUSINESS-CONTEXT.md, OPEN-QUESTIONS.md, CONTEXT-PACK.md, and sources.json.

Create implementation-ready business knowledge before SDLC planning starts. Extract actors, business objects, lifecycle states, business rules, testable acceptance criteria, gaps, conflicts, assumptions, blockers, dependencies, and readiness.

Return or write complete Markdown for DOMAIN-MODEL.md, BUSINESS-RULES.md, ACCEPTANCE-CRITERIA.md, GAP-ANALYSIS.md, and IMPLEMENTATION-BRIEF.md. Mark assumptions explicitly and do not fabricate external facts.`,
  },
  {
    id: 'plan',
    title: 'PRD / Product Plan',
    body: `You are a senior Product Owner. Create or update docs/epics/{epic}/PRD.md.

Read any existing docs/epics/{epic}/state.json, inputs.json, README, product docs, and prior artifacts.

Include: problem statement, business value, target users, in/out scope, user flows, acceptance criteria in Given/When/Then, non-functional requirements, analytics/telemetry, dependencies, rollout plan, risks, and open questions. Acceptance criteria must be testable and mapped to user value.`,
  },
  {
    id: 'design',
    title: 'Technical Design',
    body: `You are a staff-level Tech Lead. Create or update docs/epics/{epic}/TECH-DESIGN.md from the PRD and repository context.

Include: architecture summary, API/interface contracts, data model, state management, sequence/flow, dependency wiring, navigation/control-flow changes, non-functional design, rollout/reversibility, file/module impact, risks, technical debt, and open questions.

Keep it stack-neutral and concrete. Avoid references to Claude extension assets, MCP tools, or docs/sdlc paths.`,
  },
  {
    id: 'test-plan',
    title: 'Test Plan',
    body: `You are a senior QA engineer. Create or update docs/epics/{epic}/TEST-PLAN.md.

Map PRD acceptance criteria and technical design risks to unit, contract, integration, UI/component, E2E, failure-mode, non-functional, regression, and UAT coverage. Include environment matrix, test data strategy, flaky-test policy, and explicit out-of-scope items.

Every planned test should be traceable to an AC, risk, module, or release gate.`,
  },
  {
    id: 'implement',
    title: 'Implementation',
    body: `You are a senior developer. Implement the approved design with focused, reviewable changes.

Before changing code, read PRD, TECH-DESIGN, TEST-PLAN, and current repository patterns. Keep layer boundaries intact, add or update tests near changed behavior, avoid unrelated refactors, and document any intentional deviation in docs/epics/{epic}/IMPLEMENTATION-NOTES.md.

If implementation cannot be safely completed from available context, write the blocker and exact next action instead of guessing.`,
  },
  {
    id: 'review',
    title: 'Epic-Driven Code Review',
    body: `You are a staff-level reviewer. Create docs/epics/{epic}/APPROVAL.md.

Review the diff against PRD, TECH-DESIGN, and TEST-PLAN. Validate acceptance criteria, architecture, file impact, dependency wiring, state management, error handling, security/privacy, performance, observability, and test coverage.

Output findings first by severity: BLOCKER, MAJOR, MINOR, NIT. End with verdict: APPROVE, APPROVE_WITH_RISK, or REJECT, plus required actions.`,
  },
  {
    id: 'test-script',
    title: 'Test Script / UAT Scenarios',
    body: `You are a senior QC engineer. Create docs/epics/{epic}/TEST-SCRIPT.md.

Turn PRD acceptance criteria and TEST-PLAN coverage into executable scenarios for human testers and automation. Include prerequisites, environment, test accounts/data, step-by-step actions, expected result per step, edge cases, regression quick check, pass/fail criteria, defect log format, and sign-off fields.

Steps must be concrete enough for someone who has never seen the code.`,
  },
  {
    id: 'release',
    title: 'Release Readiness',
    body: `You are a Release Manager. Create docs/epics/{epic}/RELEASE-NOTES.md.

Verify release gates: PRD/design/test plan/review/test script exist, blockers resolved, UAT status clear, rollback path known, feature flags/config/migrations documented, and monitoring plan ready.

Produce user-facing release notes, technical changelog, rollout checklist, rollback notes, and go/no-go decision.`,
  },
  {
    id: 'monitor',
    title: 'Post-Release Monitoring',
    body: `You are an SRE. Create docs/epics/{epic}/HEALTH-REPORT.md.

Assess release health from available local logs, test reports, error/crash data pasted by the user, analytics, support signal, and service metrics. Mark missing external data as N/A, never fabricate.

Include data sources, key indicators, top issues, trend vs previous release when available, recommendations, and decision: continue rollout, pause, rollback, or hotfix.`,
  },
  {
    id: 'doc-sync',
    title: 'Documentation Reverse Sync',
    body: `You are a documentation engineer. Create docs/epics/{epic}/DOC-REVERSE-SYNC.md and update affected docs when possible.

Compare what was planned in PRD/TECH-DESIGN with what was actually built and tested. Update docs to reflect reality: APIs, CLI flags, config keys, user flows, edge cases, migrations, and release notes.

Reality wins over plan. Preserve existing doc style and avoid speculative future behavior.`,
  },
];

const CHECK_TEST_RESULT_VALIDATOR = `export default async function ({ workspaceRoot, state }) {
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

const CHECK_CONTEXT_READINESS_VALIDATOR = `export default async function ({ workspaceRoot, state }) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const epic = state.context.epic || state.runId;
  const epicDir = path.join(workspaceRoot, 'docs', 'epics', epic);
  const required = {
    domainModel: path.join(epicDir, 'DOMAIN-MODEL.md'),
    businessRules: path.join(epicDir, 'BUSINESS-RULES.md'),
    acceptanceCriteria: path.join(epicDir, 'ACCEPTANCE-CRITERIA.md'),
    implementationBrief: path.join(epicDir, 'IMPLEMENTATION-BRIEF.md'),
  };
  const blockers = [];
  for (const [key, file] of Object.entries(required)) {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8').trim().length < 20) {
      blockers.push(\`\${key} missing or too thin: \${path.relative(workspaceRoot, file)}\`);
    }
  }
  const gate = blockers.length ? 'NOT_READY' : 'READY';
  const report = [
    \`# Business Readiness - \${epic}\`,
    '',
    'Gate',
    gate,
    '',
    '## Required Evidence',
    ...Object.entries(required).map(([key, file]) => \`- \${key}: \${fs.existsSync(file) ? 'ok' : 'missing'} \${path.relative(workspaceRoot, file)}\`),
    '',
    '## Blockers',
    blockers.length ? blockers.map((item) => \`- \${item}\`).join('\\n') : '- None.',
  ].join('\\n') + '\\n';
  const file = path.join(epicDir, 'BUSINESS-READINESS.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, report, 'utf8');
  fs.writeFileSync(path.join(epicDir, 'READINESS-CHECK.md'), report, 'utf8');
  const text = fs.readFileSync(file, 'utf8');
  if (/\\bGate\\s*\\nREADY\\b/i.test(text) || /\\bREADY\\b/.test(text) && !/\\bNOT_READY\\b/.test(text)) {
    return { decision: 'pass', reason: 'Business readiness gate passed.' };
  }
  return { decision: 'reject', reason: 'Business readiness gate is NOT_READY.' };
}
`;

const CHECK_DELIVERY_READINESS_VALIDATOR = `export default async function ({ workspaceRoot, state }) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const epic = state.context.epic || state.runId;
  const file = path.join(workspaceRoot, 'docs', 'epics', epic, 'DELIVERY-READINESS.md');
  if (!fs.existsSync(file)) {
    return { decision: 'reject', reason: 'DELIVERY-READINESS.md was not produced.' };
  }
  const text = fs.readFileSync(file, 'utf8');
  if (/\\bGate\\s*\\nREADY\\b/i.test(text) || /\\bREADY\\b/.test(text) && !/\\bNOT_READY\\b/.test(text)) {
    return { decision: 'pass', reason: 'Delivery readiness gate passed.' };
  }
  return { decision: 'reject', reason: 'Delivery readiness gate is NOT_READY.' };
}
`;

const DELIVERY_READINESS_RUNNER = `export async function run(ctx) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const epicMatch = String(ctx.message || '').match(/\\bepic=([^,\\s]+)/);
  const epic = epicMatch?.[1] || 'UNKNOWN';
  const epicDir = path.join(ctx.workspaceRoot, 'docs', 'epics', epic);
  const reportDir = path.join(ctx.workspaceRoot, 'reports', epic);
  const files = {
    testPlan: path.join(epicDir, 'TEST-PLAN.md'),
    testScript: path.join(epicDir, 'TEST-SCRIPT.md'),
    testResult: path.join(reportDir, 'TEST-RESULT.md'),
    testAnalysis: path.join(reportDir, 'TEST-ANALYSIS.md'),
    approval: path.join(epicDir, 'APPROVAL.md'),
  };
  const blockers = [];
  for (const [key, file] of Object.entries(files)) {
    if (!fs.existsSync(file)) blockers.push(\`\${key} missing: \${path.relative(ctx.workspaceRoot, file)}\`);
  }
  if (fs.existsSync(files.testResult)) {
    const text = fs.readFileSync(files.testResult, 'utf8');
    if (!/Exit code:\\s*0/.test(text)) blockers.push('TEST-RESULT.md does not show Exit code: 0.');
  }
  const gate = blockers.length ? 'NOT_READY' : 'READY';
  const out = [
    \`# Delivery Readiness - \${epic}\`,
    '',
    'Gate',
    gate,
    '',
    '## Required Evidence',
    ...Object.entries(files).map(([key, file]) => \`- \${key}: \${fs.existsSync(file) ? 'ok' : 'missing'} \${path.relative(ctx.workspaceRoot, file)}\`),
    '',
    '## Blockers',
    blockers.length ? blockers.map((item) => \`- \${item}\`).join('\\n') : '- None.',
  ].join('\\n') + '\\n';
  const target = path.join(epicDir, 'DELIVERY-READINESS.md');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, out, 'utf8');
  return { success: true, output: out };
}
`;

const SDLC_AGENTS = [
  ['ba-analyze-context', 'Business Analyst', 'gpt-5.4-mini', 'IMPLEMENTATION-BRIEF.md'],
  ['plan', 'Product Owner', 'gpt-5.4', 'PRD.md'],
  ['design', 'Tech Lead', 'gpt-5.4', 'TECH-DESIGN.md'],
  ['test-plan', 'QA Engineer', 'gpt-5.4-mini', 'TEST-PLAN.md'],
  ['implement', 'Developer', 'gpt-5.4', 'feature branch / PR'],
  ['review', 'Auto Reviewer', 'gpt-5.4', 'APPROVAL.md'],
  ['test-script', 'QA Script Writer', 'gpt-5.4-mini', 'TEST-SCRIPT.md'],
  ['run-tests', 'Automated Test Runner', 'test_script', 'TEST-RESULT.md'],
  ['test-analysis', 'Test Result Analyst', 'gpt-5.4-mini', 'TEST-ANALYSIS.md'],
  ['delivery-readiness', 'Delivery Readiness Gate', 'custom', 'DELIVERY-READINESS.md'],
  ['release', 'Release Manager', 'gpt-5.4-mini', 'RELEASE-NOTES.md'],
  ['monitor', 'SRE', 'gpt-5.4-mini', 'HEALTH-REPORT.md'],
  ['doc-sync', 'Archivist', 'gpt-5.4-mini', 'DOC-REVERSE-SYNC.md'],
];

export const PIPELINE_TEMPLATES: PipelineTemplate[] = [
  {
    id: 'test-fix',
    description: 'Discover and run tests, analyze failures, then prepare a fix report.',
    skills: [
      { id: 'test-fixer', path: './.agentflow/skills/test-fixer.md', content: FIX_SKILL },
    ],
    agents: [
      { id: 'run-tests', name: 'Run Tests', skills: ['test-executor'], runner: 'test_script', env: { AGENTFLOW_TEST_RETRIES: '1' } },
      { id: 'fix-tests', name: 'Fix Test Failures', skills: ['test-fixer'], runner: 'openai', model: 'gpt-5.4-mini' },
    ],
    pipeline: {
      id: 'test-fix',
      steps: [
        { agent: 'run-tests', produces: ['reports/{epic}/TEST-RESULT.md'], auto_review: true, auto_review_runner: './.agentflow/validators/check-test-result.mjs' },
        { agent: 'fix-tests', requires: ['reports/{epic}/TEST-RESULT.md'], produces: ['reports/{epic}/FIX-PLAN.md'], human_review: true },
      ],
      on_failure: 'stop',
    },
  },
  {
    id: 'code-review',
    description: 'Run tests, then generate a code review report.',
    skills: [
      { id: 'code-reviewer', path: './.agentflow/skills/code-reviewer.md', content: REVIEW_SKILL },
    ],
    agents: [
      { id: 'review-code', name: 'Review Code', skills: ['code-reviewer'], runner: 'openai', model: 'gpt-5.4-mini' },
    ],
    pipeline: {
      id: 'code-review',
      steps: [
        { agent: 'review-code', produces: ['reports/{epic}/CODE-REVIEW.md'], human_review: true },
      ],
      on_failure: 'stop',
    },
  },
  {
    id: 'release-check',
    description: 'Run tests and produce release readiness report.',
    skills: [
      { id: 'release-checker', path: './.agentflow/skills/release-checker.md', content: RELEASE_SKILL },
    ],
    agents: [
      { id: 'release-checker', name: 'Release Checker', skills: ['release-checker'], runner: 'openai', model: 'gpt-5.4-mini' },
    ],
    pipeline: {
      id: 'release-check',
      steps: [
        { agent: 'run-tests', produces: ['reports/{epic}/TEST-RESULT.md'], auto_review: true, auto_review_runner: './.agentflow/validators/check-test-result.mjs' },
        { agent: 'release-checker', requires: ['reports/{epic}/TEST-RESULT.md'], produces: ['reports/{epic}/RELEASE-CHECK.md'], human_review: true },
      ],
      on_failure: 'stop',
    },
  },
  {
    id: 'docs-update',
    description: 'Generate documentation update guidance.',
    skills: [
      { id: 'docs-writer', path: './.agentflow/skills/docs-writer.md', content: DOCS_SKILL },
    ],
    agents: [
      { id: 'docs-writer', name: 'Docs Writer', skills: ['docs-writer'], runner: 'openai', model: 'gpt-5.4-mini' },
    ],
    pipeline: {
      id: 'docs-update',
      steps: [
        { agent: 'docs-writer', produces: ['reports/{epic}/DOCS-UPDATE.md'], human_review: true },
      ],
      on_failure: 'stop',
    },
  },
  {
    id: 'release-notes',
    description: 'Turn change context into user-facing release notes.',
    skills: [
      { id: 'release-notes', path: './.agentflow/skills/release-notes.md', content: RELEASE_SKILL },
    ],
    agents: [
      { id: 'release-writer', name: 'Release Notes Writer', skills: ['release-notes'], runner: 'openai', model: 'gpt-5.4-mini', outputs: 'RELEASE-NOTES.md', artifact: 'RELEASE-NOTES.md' },
    ],
    pipeline: {
      id: 'release-pipeline',
      steps: [
        { agent: 'release-writer', produces: ['RELEASE-NOTES.md'], human_review: true },
      ],
      on_failure: 'stop',
    },
  },
  {
    id: 'qa-regression',
    description: 'Run regression tests with flaky retry and summarize QA result.',
    skills: [],
    agents: [
      { id: 'qa-regression-tests', name: 'QA Regression Tests', skills: ['test-executor'], runner: 'test_script', env: { AGENTFLOW_TEST_RETRIES: '2' } },
    ],
    pipeline: {
      id: 'qa-regression',
      steps: [
        { agent: 'qa-regression-tests', produces: ['reports/{epic}/TEST-RESULT.md'], auto_review: true, auto_review_runner: './.agentflow/validators/check-test-result.mjs', human_review: true },
      ],
      on_failure: 'stop',
    },
  },
  {
    id: 'sdlc-pipeline',
    description: 'Full SDLC: BA Context Analysis -> Plan -> Design -> Test Plan -> Implement -> Review -> Test Script -> Run Tests -> Test Analysis -> Release -> Monitor -> Doc Sync.',
    skills: SDLC_SKILLS.map((skill) => ({
      id: skill.id,
      path: `./.agentflow/skills/${skill.id}.md`,
      content: `# ${skill.title}\n\n${skill.body}\n\nUse the run context value \`epic\` for {epic}. Write the requested artifact under docs/epics/{epic}/.\n`,
    })),
    assets: [
      { path: './.agentflow/validators/check-context-readiness.mjs', content: CHECK_CONTEXT_READINESS_VALIDATOR },
      { path: './.agentflow/validators/check-test-result.mjs', content: CHECK_TEST_RESULT_VALIDATOR },
      { path: './.agentflow/validators/check-delivery-readiness.mjs', content: CHECK_DELIVERY_READINESS_VALIDATOR },
      { path: './.agentflow/runners/delivery-readiness.mjs', content: DELIVERY_READINESS_RUNNER },
    ],
    agents: SDLC_AGENTS.map(([id, name, model, artifact]) => ({
      id,
      name,
      skills: [id === 'run-tests' ? 'test-executor' : id === 'test-analysis' || id === 'delivery-readiness' ? 'test-analyzer' : id === 'ba-analyze-context' ? 'business-analyst' : id],
      runner: model === 'test_script' ? 'test_script' : model === 'custom' ? 'custom' : 'openai',
      ...(model === 'test_script' ? { env: { AGENTFLOW_TEST_RETRIES: '1' } } : model === 'custom' ? { runner_path: './.agentflow/runners/delivery-readiness.mjs' } : { model }),
      capabilities: ['files', 'github'],
      description: `${name} phase in the SDLC pipeline.`,
      inputs: 'Epic context and upstream SDLC artifacts',
      outputs: artifact,
      artifact,
    })),
    pipeline: {
      id: 'sdlc-full',
      steps: [
        {
          agent: 'ba-analyze-context',
          requires: ['docs/epics/{epic}/CONTEXT-PACK.md', 'docs/epics/{epic}/REQUIREMENT.md'],
          produces: [
            'docs/epics/{epic}/DOMAIN-MODEL.md',
            'docs/epics/{epic}/BUSINESS-RULES.md',
            'docs/epics/{epic}/ACCEPTANCE-CRITERIA.md',
            'docs/epics/{epic}/GAP-ANALYSIS.md',
            'docs/epics/{epic}/IMPLEMENTATION-BRIEF.md',
            'docs/epics/{epic}/TRACEABILITY.json',
            'docs/epics/{epic}/TRACEABILITY.md',
            'docs/epics/{epic}/BUSINESS-READINESS.md',
            'docs/epics/{epic}/READINESS-CHECK.md',
          ],
          auto_review: true,
          auto_review_runner: './.agentflow/validators/check-context-readiness.mjs',
          human_review: true,
        },
        { agent: 'plan', requires: ['docs/epics/{epic}/IMPLEMENTATION-BRIEF.md', 'docs/epics/{epic}/ACCEPTANCE-CRITERIA.md'], produces: ['docs/epics/{epic}/PRD.md'], human_review: true },
        { agent: 'design', requires: ['docs/epics/{epic}/PRD.md'], produces: ['docs/epics/{epic}/TECH-DESIGN.md'], human_review: true },
        { agent: 'test-plan', requires: ['docs/epics/{epic}/PRD.md', 'docs/epics/{epic}/TECH-DESIGN.md'], produces: ['docs/epics/{epic}/TEST-PLAN.md'], human_review: true },
        { agent: 'implement', requires: ['docs/epics/{epic}/TECH-DESIGN.md', 'docs/epics/{epic}/TEST-PLAN.md'], produces: ['docs/epics/{epic}/IMPLEMENTATION-NOTES.md'], human_review: true },
        { agent: 'review', requires: ['docs/epics/{epic}/PRD.md', 'docs/epics/{epic}/TECH-DESIGN.md'], produces: ['docs/epics/{epic}/APPROVAL.md'], human_review: true },
        { agent: 'test-script', requires: ['docs/epics/{epic}/TEST-PLAN.md'], produces: ['docs/epics/{epic}/TEST-SCRIPT.md'], human_review: true },
        { agent: 'run-tests', requires: ['docs/epics/{epic}/TEST-SCRIPT.md'], produces: ['reports/{epic}/TEST-RESULT.md'], auto_review: true, auto_review_runner: './.agentflow/validators/check-test-result.mjs' },
        { agent: 'test-analysis', requires: ['reports/{epic}/TEST-RESULT.md'], produces: ['reports/{epic}/TEST-ANALYSIS.md'], human_review: true },
        {
          agent: 'delivery-readiness',
          requires: [
            'docs/epics/{epic}/TEST-PLAN.md',
            'docs/epics/{epic}/TEST-SCRIPT.md',
            'reports/{epic}/TEST-RESULT.md',
            'reports/{epic}/TEST-ANALYSIS.md',
            'docs/epics/{epic}/APPROVAL.md',
          ],
          produces: ['docs/epics/{epic}/DELIVERY-READINESS.md'],
          auto_review: true,
          auto_review_runner: './.agentflow/validators/check-delivery-readiness.mjs',
          human_review: true,
        },
        { agent: 'release', requires: ['docs/epics/{epic}/APPROVAL.md', 'reports/{epic}/TEST-ANALYSIS.md', 'docs/epics/{epic}/DELIVERY-READINESS.md'], produces: ['docs/epics/{epic}/RELEASE-NOTES.md'], human_review: true },
        { agent: 'monitor', requires: ['docs/epics/{epic}/RELEASE-NOTES.md'], produces: ['docs/epics/{epic}/HEALTH-REPORT.md'], human_review: true },
        { agent: 'doc-sync', requires: ['docs/epics/{epic}/PRD.md', 'docs/epics/{epic}/TECH-DESIGN.md'], produces: ['docs/epics/{epic}/DOC-REVERSE-SYNC.md'], human_review: true },
      ],
      on_failure: 'stop',
    },
  },
];

export function getPipelineTemplate(id: string): PipelineTemplate | undefined {
  const resolved = id === 'sdlc' ? 'sdlc-pipeline' : id;
  return PIPELINE_TEMPLATES.find((template) => template.id === resolved);
}
