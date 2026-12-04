/**
 * Care supports (CARE_PLAN_OPTION) items may sit under several parents. The
 * canonical store is `metadata.parentIds`; `metadata.parentId` is kept as a
 * legacy mirror of the first parent so older clients keep working. Rows saved
 * before `parentIds` existed carry only `parentId`; they are read through
 * `carePlanOptionParentIds` (which falls back to `[parentId]`) and gain
 * `parentIds` the next time they are saved; no data migration rewrites them.
 *
 * An item listed under several parents is still a single catalog row, so the
 * shift checklist holds exactly one record for it: completing it under one
 * parent completes it under every parent.
 */

export type CarePlanOptionParentMetadataLike = {
  parentId?: unknown;
  parentIds?: unknown;
  isParent?: unknown;
  categoryKey?: unknown;
};

export type CarePlanOptionParentLike = {
  id: string;
  metadata?: CarePlanOptionParentMetadataLike | null;
};

const DEFAULT_CATEGORY_KEY = 'CHECKLIST';

function pushUniqueId(target: string[], value: unknown): void {
  if (typeof value !== 'string') return;
  const id = value.trim();
  if (id && !target.includes(id)) target.push(id);
}

/** Every parent id of an option: `parentIds` first, then the legacy `parentId`. */
export function carePlanOptionParentIds(
  metadata?: CarePlanOptionParentMetadataLike | null,
): string[] {
  const ids: string[] = [];
  const list = metadata?.parentIds;
  if (Array.isArray(list)) {
    for (const value of list as unknown[]) pushUniqueId(ids, value);
  }
  pushUniqueId(ids, metadata?.parentId);
  return ids;
}

/**
 * Read-side view of an option's metadata with `parentIds` always present.
 * Legacy rows that only carry `parentId` get `parentIds: [parentId]` derived
 * here (self-references dropped); nothing is written back. The row stores the
 * new shape the next time it is saved.
 */
export function withCarePlanOptionParentIds<
  T extends CarePlanOptionParentMetadataLike,
>(selfId: string, metadata: T | null | undefined): T | null | undefined {
  if (!metadata || typeof metadata !== 'object') return metadata;
  if (Array.isArray(metadata.parentIds)) return metadata;
  return {
    ...metadata,
    parentIds: carePlanOptionParentIds(metadata).filter((id) => id !== selfId),
  };
}

/**
 * Parent ids requested in a create/update payload.
 * - `parentIds` wins when present (`null` clears every parent).
 * - otherwise a legacy `parentId` maps to `[parentId]` (`null`/'' clears).
 * - `undefined` when the payload does not touch the parents.
 * Throws an Error with a user-facing message on a malformed value.
 */
export function requestedCarePlanOptionParentIds(
  payload?: Record<string, unknown> | null,
): string[] | undefined {
  if (!payload) return undefined;

  if (payload.parentIds !== undefined) {
    const raw = payload.parentIds;
    if (raw === null) return [];
    if (!Array.isArray(raw)) {
      throw new Error('Parent items must be a list of item ids');
    }
    const ids: string[] = [];
    for (const value of raw as unknown[]) {
      if (typeof value !== 'string') {
        throw new Error('Invalid parent item reference');
      }
      pushUniqueId(ids, value);
    }
    return ids;
  }

  if (payload.parentId !== undefined) {
    const raw = payload.parentId;
    if (raw === null || raw === '') return [];
    if (typeof raw !== 'string') {
      throw new Error('Invalid parent item reference');
    }
    const id = raw.trim();
    return id ? [id] : [];
  }

  return undefined;
}

/** Order-insensitive comparison of two parent id lists. */
export function sameCarePlanOptionParentIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((id, index) => id === sortedB[index]);
}

function categoryKeyOf(metadata?: CarePlanOptionParentMetadataLike | null) {
  const raw =
    typeof metadata?.categoryKey === 'string' ? metadata.categoryKey.trim() : '';
  return raw ? raw.toUpperCase() : DEFAULT_CATEGORY_KEY;
}

/**
 * Validates a set of parents for an option. Returns a user-facing error
 * message, or null when the parents are valid.
 *
 * Rules: each parent exists, is flagged as a parent item and shares the
 * item's category; an item is never its own parent nor placed beneath one of
 * its own descendants; and no path through the tree exceeds `maxDepth`.
 */
export function carePlanOptionParentsError(params: {
  selfId?: string;
  parentIds: string[];
  categoryKey: string;
  options: CarePlanOptionParentLike[];
  maxDepth: number;
}): string | null {
  const { selfId, parentIds, categoryKey, options, maxDepth } = params;
  if (parentIds.length === 0) return null;

  const byId = new Map(options.map((option) => [option.id, option]));
  const parentsOf = (id: string): string[] =>
    carePlanOptionParentIds(byId.get(id)?.metadata).filter(
      (parentId) => parentId !== id && byId.has(parentId),
    );

  for (const parentId of parentIds) {
    if (selfId && parentId === selfId) {
      return 'An item cannot be its own parent';
    }
    const parent = byId.get(parentId);
    if (!parent) return 'Parent item not found';
    if (parent.metadata?.isParent !== true) {
      return 'Selected parent must be marked as a parent item';
    }
    if (categoryKeyOf(parent.metadata) !== categoryKey) {
      return 'Parent item must belong to the same category';
    }
  }

  // Walk up from every chosen parent: catches cycles and measures depth.
  const depthMemo = new Map<string, number>();
  let cycle = false;
  const depthOf = (id: string, path: Set<string>): number => {
    if (selfId && id === selfId) {
      cycle = true;
      return 0;
    }
    const cached = depthMemo.get(id);
    if (cached !== undefined) return cached;
    if (path.has(id)) return 0; // pre-existing bad data; do not loop forever
    path.add(id);
    let depth = 1;
    for (const parentId of parentsOf(id)) {
      depth = Math.max(depth, 1 + depthOf(parentId, path));
    }
    path.delete(id);
    depthMemo.set(id, depth);
    return depth;
  };

  let parentDepth = 0;
  for (const parentId of parentIds) {
    parentDepth = Math.max(parentDepth, depthOf(parentId, new Set()));
    if (cycle) {
      return 'An item cannot be moved under one of its own sub-items';
    }
  }

  const subtreeHeight = selfId ? subtreeHeightOf(selfId, options) : 1;
  if (parentDepth + subtreeHeight > maxDepth) {
    return `Care supports items can only be nested ${maxDepth} levels deep`;
  }
  return null;
}

/** Levels occupied by an item and its descendants (1 for a leaf). */
function subtreeHeightOf(
  rootId: string,
  options: CarePlanOptionParentLike[],
): number {
  const childrenByParent = new Map<string, string[]>();
  for (const option of options) {
    for (const parentId of carePlanOptionParentIds(option.metadata)) {
      if (parentId === option.id) continue;
      const bucket = childrenByParent.get(parentId) ?? [];
      bucket.push(option.id);
      childrenByParent.set(parentId, bucket);
    }
  }

  const heightOf = (id: string, path: Set<string>): number => {
    if (path.has(id)) return 0;
    path.add(id);
    let height = 1;
    for (const childId of childrenByParent.get(id) ?? []) {
      height = Math.max(height, 1 + heightOf(childId, path));
    }
    path.delete(id);
    return height;
  };

  return heightOf(rootId, new Set());
}

/** Ids of active options listing `parentId` among their parents. */
export function carePlanOptionChildIds(
  parentId: string,
  options: CarePlanOptionParentLike[],
): string[] {
  return options
    .filter(
      (option) =>
        option.id !== parentId &&
        carePlanOptionParentIds(option.metadata).includes(parentId),
    )
    .map((option) => option.id);
}
