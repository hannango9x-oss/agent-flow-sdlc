export default async function ({ workspaceRoot, state }) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const epic = state.context.epic || state.runId;
  const file = path.join(workspaceRoot, 'docs', 'epics', epic, 'DELIVERY-READINESS.md');
  if (!fs.existsSync(file)) {
    return { decision: 'reject', reason: 'DELIVERY-READINESS.md was not produced.' };
  }
  const text = fs.readFileSync(file, 'utf8');
  if (/\bGate\s*\nREADY\b/i.test(text) || /\bREADY\b/.test(text) && !/\bNOT_READY\b/.test(text)) {
    return { decision: 'pass', reason: 'Delivery readiness gate passed.' };
  }
  return { decision: 'reject', reason: 'Delivery readiness gate is NOT_READY.' };
}
