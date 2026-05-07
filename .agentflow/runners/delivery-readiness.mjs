export async function run(ctx) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const epicMatch = String(ctx.message || '').match(/\bepic=([^,\s]+)/);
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
    if (!fs.existsSync(file)) blockers.push(`${key} missing: ${path.relative(ctx.workspaceRoot, file)}`);
  }
  if (fs.existsSync(files.testResult)) {
    const text = fs.readFileSync(files.testResult, 'utf8');
    if (!/Exit code:\s*0/.test(text)) blockers.push('TEST-RESULT.md does not show Exit code: 0.');
  }
  const gate = blockers.length ? 'NOT_READY' : 'READY';
  const out = [
    `# Delivery Readiness - ${epic}`,
    '',
    `Gate`,
    gate,
    '',
    '## Required Evidence',
    ...Object.entries(files).map(([key, file]) => `- ${key}: ${fs.existsSync(file) ? 'ok' : 'missing'} ${path.relative(ctx.workspaceRoot, file)}`),
    '',
    '## Blockers',
    blockers.length ? blockers.map((item) => `- ${item}`).join('\n') : '- None.',
  ].join('\n') + '\n';
  const target = path.join(epicDir, 'DELIVERY-READINESS.md');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, out, 'utf8');
  return { success: true, output: out };
}
