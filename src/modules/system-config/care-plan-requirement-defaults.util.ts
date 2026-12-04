/**
 * "Time Required" / "Notes Required" settings for care supports.
 *
 * A care supports category (CARE_PLAN_CATEGORY) carries top-level defaults in
 * `metadata.timeRequired` / `metadata.notesRequired`. Each care supports item
 * (CARE_PLAN_OPTION) stores its own value in the same metadata keys, which an
 * admin may override per item.
 *
 * Inheritance is copy-on-write and never retroactive: an item takes its
 * category's value when it is created (or moved to another category, or reset
 * with `null`) without an explicit value. Changing a category's defaults later
 * does not rewrite items that already hold a value.
 */

export const CARE_PLAN_REQUIREMENT_KEYS = [
  'timeRequired',
  'notesRequired',
] as const;

export type CarePlanRequirementKey =
  (typeof CARE_PLAN_REQUIREMENT_KEYS)[number];

export type CarePlanRequirements = Record<CarePlanRequirementKey, boolean>;

type MetadataLike = Record<string, unknown> | null | undefined;

/** Category-level defaults; anything other than `true` is `false`. */
export function categoryRequirementDefaults(
  categoryMetadata: MetadataLike,
): CarePlanRequirements {
  return {
    timeRequired: categoryMetadata?.timeRequired === true,
    notesRequired: categoryMetadata?.notesRequired === true,
  };
}

/**
 * Effective requirement values for a care supports item.
 *
 * Per key:
 * - a boolean in the request is an explicit per-item value and always wins;
 * - `null` in the request resets the item to its category's default;
 * - otherwise the item keeps its stored boolean, unless it has none yet or it
 *   is moving to another category, in which case it inherits the category's
 *   default.
 */
export function resolveCarePlanOptionRequirements(params: {
  requestMetadata: MetadataLike;
  existingMetadata: MetadataLike;
  categoryMetadata: MetadataLike;
  categoryChanged: boolean;
}): CarePlanRequirements {
  const { requestMetadata, existingMetadata, categoryMetadata } = params;
  const defaults = categoryRequirementDefaults(categoryMetadata);
  const result = { ...defaults };

  for (const key of CARE_PLAN_REQUIREMENT_KEYS) {
    const requested = requestMetadata?.[key];
    if (typeof requested === 'boolean') {
      result[key] = requested;
      continue;
    }
    if (requested === null) {
      result[key] = defaults[key];
      continue;
    }
    const stored = existingMetadata?.[key];
    if (typeof stored === 'boolean' && !params.categoryChanged) {
      result[key] = stored;
    }
  }

  return result;
}
