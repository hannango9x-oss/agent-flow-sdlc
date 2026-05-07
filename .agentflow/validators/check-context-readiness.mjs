export default async function ({ workspaceRoot, state }) {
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
      blockers.push(`${key} missing or too thin: ${path.relative(workspaceRoot, file)}`);
    }
  }
  const gate = blockers.length ? 'NOT_READY' : 'READY';
  const report = [
    `# Business Readiness - ${epic}`,
    '',
    'Gate',
    gate,
    '',
    '## Required Evidence',
    ...Object.entries(required).map(([key, file]) => `- ${key}: ${fs.existsSync(file) ? 'ok' : 'missing'} ${path.relative(workspaceRoot, file)}`),
    '',
    '## Blockers',
    blockers.length ? blockers.map((item) => `- ${item}`).join('\n') : '- None.',
  ].join('\n') + '\n';
  const file = path.join(epicDir, 'BUSINESS-READINESS.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, report, 'utf8');
  fs.writeFileSync(path.join(epicDir, 'READINESS-CHECK.md'), report, 'utf8');
  const text = fs.readFileSync(file, 'utf8');
  if (/\bGate\s*\nREADY\b/i.test(text) || /\bREADY\b/.test(text) && !/\bNOT_READY\b/.test(text)) {
    return { decision: 'pass', reason: 'Business readiness gate passed.' };
  }
  return { decision: 'reject', reason: 'Business readiness gate is NOT_READY.' };
}
