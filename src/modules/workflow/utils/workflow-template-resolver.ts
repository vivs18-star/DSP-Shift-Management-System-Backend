function stringifyTemplateValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return '';
    }
  }
  return '';
}

function getValueByPath(
  context: Record<string, unknown>,
  path: string,
): unknown {
  if (!path) return undefined;
  const segments = path
    .split('.')
    .map((segment) => segment.trim())
    .filter(Boolean);
  if (segments.length === 0) return undefined;

  let current: unknown = context;
  for (const segment of segments) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export function resolveWorkflowTemplate(
  template: string,
  context: Record<string, unknown>,
): string {
  if (!template) return '';
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawPath) => {
    const path = String(rawPath).trim();
    if (!path) return '';
    const value = getValueByPath(context, path);
    return stringifyTemplateValue(value);
  });
}
