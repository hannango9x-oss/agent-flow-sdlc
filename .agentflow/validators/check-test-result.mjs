export default async function ({ workspaceRoot, state }) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const epic = state.context.epic || state.runId;
  const file = path.join(workspaceRoot, 'reports', epic, 'TEST-RESULT.md');
  if (!fs.existsSync(file)) {
    return { decision: 'reject', reason: 'TEST-RESULT.md was not produced.' };
  }
  const text = fs.readFileSync(file, 'utf8');
  if (/Exit code:\s*0/.test(text)) {
    return { decision: 'pass', reason: 'Test command exited with code 0.' };
  }
  return { decision: 'reject', reason: 'Test command did not exit with code 0.' };
}
