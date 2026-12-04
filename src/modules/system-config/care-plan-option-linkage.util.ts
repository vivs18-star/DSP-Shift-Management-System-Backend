/**
 * "If checked, show" linkage between care supports items (CARE_PLAN_OPTION).
 *
 * An item may list other items in `metadata.showWhenCheckedItemIds`. Clients
 * keep those linked items hidden until the trigger item is checked. Links are
 * stored on the trigger item only and must form a DAG (no self links, no
 * cycles) so a reveal can never loop.
 */

export const SHOW_WHEN_CHECKED_METADATA_KEY = 'showWhenCheckedItemIds';

/** Upper bound on links per item; keeps the multi-select payload sane. */
export const MAX_SHOW_WHEN_CHECKED_LINKS = 100;

export type CarePlanLinkOptionLike = {
  id: string;
  metadata?: { showWhenCheckedItemIds?: unknown } | null;
};

export class CarePlanLinkageError extends Error {}

/**
 * Normalise a raw `showWhenCheckedItemIds` value from a request payload.
 * `undefined` means "not provided"; `null` clears the links. Ids are trimmed
 * and de-duplicated, keeping first-seen order.
 */
export function normalizeShowWhenCheckedIds(
  raw: unknown,
): string[] | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new CarePlanLinkageError(
      '"If checked, show" items must be a list of item ids',
    );
  }
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const value of raw) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new CarePlanLinkageError(
        'Invalid item reference in "If checked, show"',
      );
    }
    const id = value.trim();
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  if (ids.length > MAX_SHOW_WHEN_CHECKED_LINKS) {
    throw new CarePlanLinkageError(
      `An item can reveal at most ${MAX_SHOW_WHEN_CHECKED_LINKS} other items`,
    );
  }
  return ids;
}

/** Linked ids stored on an option (tolerates legacy / malformed metadata). */
export function showWhenCheckedIdsOf(option: CarePlanLinkOptionLike): string[] {
  const raw = option.metadata?.showWhenCheckedItemIds;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (value): value is string => typeof value === 'string' && !!value.trim(),
  );
}

export type CarePlanLinkLabeledOptionLike = CarePlanLinkOptionLike & {
  label: string;
};

/** Label comparison key used to match shift items to catalog options. */
export const carePlanLinkLabelKey = (
  label: string | null | undefined,
): string =>
  String(label ?? '')
    .trim()
    .toLowerCase();
const labelKey = carePlanLinkLabelKey;

/**
 * Labels (lowercased) of shift checklist items that are currently hidden by
 * "If checked, show" linkage, so they must not block documentation.
 *
 * Shift items are matched to catalog options by label. An item is hidden when
 * it is a link target of at least one trigger option present on the shift and
 * none of those present triggers is checked. A linked item whose triggers are
 * not on the shift at all is shown (and validated) as usual.
 */
export function hiddenLinkedItemLabels(
  items: Array<{ label: string; checked: boolean }>,
  options: CarePlanLinkLabeledOptionLike[],
): Set<string> {
  const hidden = new Set<string>();
  if (items.length === 0 || options.length === 0) return hidden;

  const checkedByLabel = new Map<string, boolean>();
  for (const item of items) {
    const key = labelKey(item.label);
    if (!key) continue;
    checkedByLabel.set(key, (checkedByLabel.get(key) ?? false) || item.checked);
  }

  const optionLabelById = new Map(
    options.map((option) => [option.id, labelKey(option.label)]),
  );

  // target label -> whether any present trigger is checked
  const revealState = new Map<string, boolean>();
  for (const trigger of options) {
    const triggerKey = labelKey(trigger.label);
    if (!checkedByLabel.has(triggerKey)) continue;
    const triggerChecked = checkedByLabel.get(triggerKey) === true;
    for (const targetId of showWhenCheckedIdsOf(trigger)) {
      const targetKey = optionLabelById.get(targetId);
      if (!targetKey || targetKey === triggerKey) continue;
      revealState.set(
        targetKey,
        (revealState.get(targetKey) ?? false) || triggerChecked,
      );
    }
  }

  for (const [targetKey, revealed] of revealState) {
    if (!revealed && checkedByLabel.has(targetKey)) hidden.add(targetKey);
  }
  return hidden;
}

/**
 * Validate the links an item is about to store. `options` must be every live
 * CARE_PLAN_OPTION of the same organization, so unknown, deleted and
 * cross-org ids are all rejected as "not found".
 *
 * Throws CarePlanLinkageError on a self link, an unknown item or a cycle.
 */
export function assertValidShowWhenCheckedLinks(
  selfId: string | undefined,
  targetIds: string[],
  options: CarePlanLinkOptionLike[],
): void {
  if (targetIds.length === 0) return;

  const byId = new Map(options.map((option) => [option.id, option]));
  for (const id of targetIds) {
    if (selfId && id === selfId) {
      throw new CarePlanLinkageError('An item cannot reveal itself');
    }
    if (!byId.has(id)) {
      throw new CarePlanLinkageError(
        'One or more "If checked, show" items were not found',
      );
    }
  }

  // A brand-new item has no incoming links, so it cannot close a cycle.
  if (!selfId) return;

  const edgesOf = (id: string): string[] => {
    if (id === selfId) return targetIds;
    const option = byId.get(id);
    return option ? showWhenCheckedIdsOf(option) : [];
  };

  // Walk from each new target; reaching selfId again means a cycle.
  const visited = new Set<string>();
  const stack = [...targetIds];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === selfId) {
      throw new CarePlanLinkageError(
        '"If checked, show" links cannot form a loop',
      );
    }
    if (visited.has(current)) continue;
    visited.add(current);
    for (const next of edgesOf(current)) {
      if (!visited.has(next)) stack.push(next);
    }
  }
}
