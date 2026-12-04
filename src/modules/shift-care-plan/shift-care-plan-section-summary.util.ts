import { SystemConfig } from '@modules/system-config/entities/system-config.entity';

/** Prompt the DSP app shows above a section summary (rendered by the frontend). */
export const SECTION_SUMMARY_PROMPT =
  'How did you support all the above items?';

/** Longest section summary we accept, to bound jsonb growth. */
export const SECTION_SUMMARY_MAX_LENGTH = 10_000;

const DEFAULT_CATEGORY_KEY = 'CHECKLIST';

/** Category keys on items/configs are compared trimmed and upper-cased. */
export function normalizeCareCategoryKey(
  key: string | null | undefined,
): string {
  const raw = (key ?? '').trim().toUpperCase();
  return raw || DEFAULT_CATEGORY_KEY;
}

/**
 * Category keys whose CARE_PLAN_CATEGORY config has
 * "One Summary for Entire Section" enabled.
 */
export function oneSummaryCategoryKeysFromConfigs(
  configs: Pick<SystemConfig, 'metadata' | 'isActive'>[],
): string[] {
  const keys = new Set<string>();
  for (const row of configs ?? []) {
    if (row?.isActive === false) continue;
    if (row?.metadata?.oneSummaryForSection !== true) continue;
    const key =
      typeof row.metadata.key === 'string' ? row.metadata.key.trim() : '';
    if (!key) continue;
    keys.add(key.toUpperCase());
  }
  return [...keys].sort();
}

export function isOneSummaryCategory(
  oneSummaryCategories: string[] | null | undefined,
  category: string | null | undefined,
): boolean {
  if (!oneSummaryCategories || oneSummaryCategories.length === 0) return false;
  const key = normalizeCareCategoryKey(category);
  return oneSummaryCategories.some(
    (k) => normalizeCareCategoryKey(k) === key,
  );
}

/**
 * Validate and merge incoming section summaries into the stored map.
 * Keys are normalized; a blank or null value clears that category's summary.
 * Returns null when no summaries remain.
 */
export function mergeSectionSummaries(
  existing: Record<string, string> | null | undefined,
  incoming: Record<string, unknown> | null | undefined,
): Record<string, string> | null {
  const merged: Record<string, string> = { ...(existing ?? {}) };
  for (const [rawKey, rawValue] of Object.entries(incoming ?? {})) {
    if (!rawKey.trim()) {
      throw new Error('Section summary category key is required.');
    }
    const key = normalizeCareCategoryKey(rawKey);
    if (rawValue === null || rawValue === undefined) {
      delete merged[key];
      continue;
    }
    if (typeof rawValue !== 'string') {
      throw new Error(`Section summary for ${key} must be text.`);
    }
    const text = rawValue.trim();
    if (text.length > SECTION_SUMMARY_MAX_LENGTH) {
      throw new Error(
        `Section summary for ${key} must be at most ${SECTION_SUMMARY_MAX_LENGTH} characters.`,
      );
    }
    if (!text) {
      delete merged[key];
    } else {
      merged[key] = text;
    }
  }
  return Object.keys(merged).length > 0 ? merged : null;
}

type SectionSummaryItem = {
  category: string | null | undefined;
  status: string | null | undefined;
  commentRequired?: boolean | null;
};

/**
 * Categories (one-summary only) that still need a section summary: at least
 * one item is COMPLETED and requires a note, but no summary is stored.
 */
export function categoriesMissingSectionSummary(
  items: SectionSummaryItem[],
  oneSummaryCategories: string[] | null | undefined,
  sectionSummaries: Record<string, string> | null | undefined,
): string[] {
  if (!oneSummaryCategories || oneSummaryCategories.length === 0) return [];
  const summaries = new Map<string, string>();
  for (const [key, value] of Object.entries(sectionSummaries ?? {})) {
    if (typeof value === 'string') {
      summaries.set(normalizeCareCategoryKey(key), value.trim());
    }
  }
  const missing = new Set<string>();
  for (const item of items) {
    if (!isOneSummaryCategory(oneSummaryCategories, item.category)) continue;
    if (item.status !== 'COMPLETED' || item.commentRequired !== true) continue;
    const key = normalizeCareCategoryKey(item.category);
    if (!summaries.get(key)) missing.add(key);
  }
  return [...missing].sort();
}
