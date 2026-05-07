export function ensureObjectArray(doc: Record<string, unknown>, key: string): Array<Record<string, unknown>> {
  if (!Array.isArray(doc[key])) { doc[key] = []; }
  return doc[key] as Array<Record<string, unknown>>;
}

export function upsertById(
  items: Array<Record<string, unknown>>,
  item: Record<string, unknown>,
  opts: { replace?: boolean } = {},
): void {
  const idx = items.findIndex((candidate) => candidate.id === item.id);
  if (idx >= 0) {
    if (opts.replace !== false) { items[idx] = item; }
    return;
  }
  items.push(item);
}
