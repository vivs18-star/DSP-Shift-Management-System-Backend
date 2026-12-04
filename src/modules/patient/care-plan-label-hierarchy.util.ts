/**
 * Care-supports hierarchy: catalog options that currently have sub-items must
 * not be saved as actionable client checklist labels.
 */

import { carePlanOptionParentIds } from '../system-config/care-plan-option-parents.util';

export type CarePlanHierarchyOptionLike = {
  id: string;
  label: string;
  metadata?: {
    parentId?: string | null;
    parentIds?: string[] | null;
  } | null;
};

/** First parent of an option (legacy single-parent view). */
export function optionParentId(
  item: CarePlanHierarchyOptionLike,
): string | null {
  return optionParentIds(item)[0] ?? null;
}

/** Every parent an option is listed under. */
export function optionParentIds(item: CarePlanHierarchyOptionLike): string[] {
  return carePlanOptionParentIds(item.metadata ?? null);
}

export function catalogParentIdsWithChildren(
  options: CarePlanHierarchyOptionLike[],
): Set<string> {
  const byId = new Set(options.map((item) => item.id));
  const parents = new Set<string>();
  for (const item of options) {
    for (const parentId of optionParentIds(item)) {
      if (parentId === item.id || !byId.has(parentId)) continue;
      parents.add(parentId);
    }
  }
  return parents;
}

/** Lowercased labels of catalog options that currently have sub-items. */
export function nonAssignableCatalogLabels(
  options: CarePlanHierarchyOptionLike[],
): Set<string> {
  const parentIds = catalogParentIdsWithChildren(options);
  const labels = new Set<string>();
  for (const item of options) {
    if (!parentIds.has(item.id)) continue;
    const label = item.label.trim().toLowerCase();
    if (label) labels.add(label);
  }
  return labels;
}

export function findNonAssignableCarePlanLabels(
  labels: Array<{ label: string; actionable?: boolean }>,
  options: CarePlanHierarchyOptionLike[],
): string[] {
  const blocked = nonAssignableCatalogLabels(options);
  if (blocked.size === 0) return [];
  const hits: string[] = [];
  for (const item of labels) {
    if (item.actionable === false) continue;
    const key = String(item.label ?? '')
      .trim()
      .toLowerCase();
    if (key && blocked.has(key)) hits.push(item.label.trim());
  }
  return hits;
}
