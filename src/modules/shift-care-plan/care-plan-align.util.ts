import { ShiftCarePlanItem } from './entities/shift-care-plan-item.entity';

function resolveResponseRoot(
  response: Record<string, unknown>,
): Record<string, unknown> {
  if (response.data && typeof response.data === 'object') {
    return response.data as Record<string, unknown>;
  }
  return response;
}

function extractSuggestionText(entry: Record<string, unknown>): string | null {
  const value = entry.suggestion ?? entry.comment;
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }
  return null;
}

function matchesCarePlanItem(
  entry: Record<string, unknown>,
  item: ShiftCarePlanItem,
): boolean {
  const entryId = entry.id ?? entry.item_id ?? entry.itemId;
  if (typeof entryId === 'string' && entryId.trim() && entryId === item.id) {
    return true;
  }

  const label = entry.label;
  return (
    typeof label === 'string' &&
    label.trim().toLowerCase() === item.label.trim().toLowerCase()
  );
}

export function extractAlignSuggestionForItem(
  response: unknown,
  item: ShiftCarePlanItem,
): string | null {
  if (!response || typeof response !== 'object') {
    return null;
  }

  const root = resolveResponseRoot(response as Record<string, unknown>);
  const suggestions = root.suggestions;
  if (!Array.isArray(suggestions) || suggestions.length === 0) {
    return null;
  }

  for (const entry of suggestions) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (!matchesCarePlanItem(record, item)) continue;
    const suggestion = extractSuggestionText(record);
    if (suggestion) return suggestion;
  }

  if (suggestions.length === 1) {
    const only = suggestions[0];
    if (only && typeof only === 'object') {
      return extractSuggestionText(only as Record<string, unknown>);
    }
  }

  return null;
}

export function extractCarePlanCoverage(
  response: unknown,
): Record<string, boolean> {
  if (!response || typeof response !== 'object') {
    return {};
  }

  const root = resolveResponseRoot(response as Record<string, unknown>);
  const coverage =
    root.care_plan_coverage ??
    root.carePlanCoverage ??
    (root.data &&
      typeof root.data === 'object' &&
      (root.data as Record<string, unknown>).care_plan_coverage);

  if (!coverage || typeof coverage !== 'object') {
    return {};
  }

  const result: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(
    coverage as Record<string, unknown>,
  )) {
    if (typeof value === 'boolean') {
      result[key] = value;
    }
  }
  return result;
}

export function getMissingCarePlansFromCoverage(
  coverage: Record<string, boolean>,
): string[] {
  return Object.entries(coverage)
    .filter(([, covered]) => covered === false)
    .map(([name]) => name.trim())
    .filter(Boolean);
}
