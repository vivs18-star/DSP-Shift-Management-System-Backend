/**
 * Helpers for workflow reminder behaviour (issue #211):
 * - tag overrides ("If tagged 'New Hire', use template X every 2m")
 * - stop conditions ("until filled out", "after N times", "at date/time")
 *
 * Kept free of Nest/TypeORM dependencies so they can be unit tested directly
 * and shared between workflow validation and the execution engine.
 */

export enum ReminderStopCondition {
  UNTIL_FIELD_FILLED = 'UNTIL_FIELD_FILLED',
  AFTER_N_TIMES = 'AFTER_N_TIMES',
  AT_DATETIME = 'AT_DATETIME',
}

export type NotificationTagOverride = {
  tagId: string;
  templateId?: string;
  repeatIntervalMinutes?: number;
};

export type ReminderStopConfig = {
  stopCondition: ReminderStopCondition | null;
  stopField: string | null;
  stopAt: Date | null;
  stopAfterCount: number | null;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Parses `props.tagOverrides`, dropping entries without a tag id. */
export function normalizeTagOverrides(raw: unknown): NotificationTagOverride[] {
  if (!Array.isArray(raw)) return [];
  const overrides: NotificationTagOverride[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const tagId = asTrimmedString(record.tagId);
    if (!tagId) continue;
    const templateId = asTrimmedString(record.templateId);
    const interval = Number(record.repeatIntervalMinutes);
    overrides.push({
      tagId,
      ...(templateId ? { templateId } : {}),
      ...(Number.isFinite(interval) && interval > 0
        ? { repeatIntervalMinutes: interval }
        : {}),
    });
  }
  return overrides;
}

/** The first override (in configured order) whose tag the recipient has wins. */
export function resolveTagOverride(
  overrides: NotificationTagOverride[],
  recipientTagIds: Iterable<string>,
): NotificationTagOverride | null {
  const tagIds = new Set(recipientTagIds);
  if (tagIds.size === 0) return null;
  return overrides.find((override) => tagIds.has(override.tagId)) ?? null;
}

/** Returns an error message when the tag override config is invalid. */
export function validateTagOverrides(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) return 'tag overrides must be a list';
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      return 'each tag override must be an object';
    }
    const record = entry as Record<string, unknown>;
    const tagId = asTrimmedString(record.tagId);
    if (!tagId || !UUID_PATTERN.test(tagId)) {
      return 'each tag override requires a valid tag';
    }
    const templateId = asTrimmedString(record.templateId);
    if (record.templateId !== undefined && record.templateId !== null) {
      if (templateId && !UUID_PATTERN.test(templateId)) {
        return 'tag override template must be a valid template id';
      }
    }
    if (
      record.repeatIntervalMinutes !== undefined &&
      record.repeatIntervalMinutes !== null
    ) {
      const interval = Number(record.repeatIntervalMinutes);
      if (!Number.isFinite(interval) || interval <= 0) {
        return 'tag override repeat interval must be a positive number of minutes';
      }
    }
  }
  return null;
}

export function getReminderStopConfig(
  props: Record<string, unknown>,
): ReminderStopConfig {
  const rawCondition = asTrimmedString(props.stopCondition).toUpperCase();
  const stopCondition = (
    Object.values(ReminderStopCondition) as string[]
  ).includes(rawCondition)
    ? (rawCondition as ReminderStopCondition)
    : null;
  const stopField = asTrimmedString(props.stopField) || null;
  const stopAtRaw = asTrimmedString(props.stopAt);
  const stopAtDate = stopAtRaw ? new Date(stopAtRaw) : null;
  const stopAt =
    stopAtDate && !Number.isNaN(stopAtDate.getTime()) ? stopAtDate : null;
  const count = Number(props.stopAfterCount);
  return {
    stopCondition,
    stopField,
    stopAt,
    stopAfterCount: Number.isInteger(count) && count > 0 ? count : null,
  };
}

/** Returns an error message when the stop condition config is invalid. */
export function validateReminderStopConfig(
  props: Record<string, unknown>,
): string | null {
  if (
    props.stopCondition === undefined ||
    props.stopCondition === null ||
    props.stopCondition === ''
  ) {
    return null;
  }
  const config = getReminderStopConfig(props);
  switch (config.stopCondition) {
    case ReminderStopCondition.UNTIL_FIELD_FILLED:
      return config.stopField
        ? null
        : 'stop condition "until filled out" requires a field';
    case ReminderStopCondition.AT_DATETIME:
      return config.stopAt
        ? null
        : 'stop condition "at date/time" requires a valid date/time';
    case ReminderStopCondition.AFTER_N_TIMES:
      return config.stopAfterCount || Number(props.maxAttempts) > 0
        ? null
        : 'stop condition "after N times" requires a positive count';
    default:
      return 'uses an unsupported stop condition';
  }
}

export function isFieldValueFilled(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'object' && !(value instanceof Date)) {
    return Object.keys(value).length > 0;
  }
  return true;
}

/**
 * True when reminders should stop. AFTER_N_TIMES is enforced through the
 * scheduled job's `maxAttempts`, so it never stops a run here.
 */
export function isReminderStopConditionMet(
  config: ReminderStopConfig,
  subject: Record<string, unknown> | null,
  now: Date = new Date(),
): boolean {
  switch (config.stopCondition) {
    case ReminderStopCondition.UNTIL_FIELD_FILLED:
      if (!config.stopField || !subject) return false;
      return isFieldValueFilled(subject[config.stopField]);
    case ReminderStopCondition.AT_DATETIME:
      return !!config.stopAt && now.getTime() >= config.stopAt.getTime();
    default:
      return false;
  }
}
