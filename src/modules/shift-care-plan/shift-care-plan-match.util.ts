import { ShiftCarePlanItem } from './entities/shift-care-plan-item.entity';

export type ShiftCarePlanItemDefinitionFields = Pick<
  ShiftCarePlanItem,
  'sourceLabelKey' | 'label' | 'frequencyKind' | 'intervalHours' | 'timesPerDay'
> &
  Partial<Pick<ShiftCarePlanItem, 'intervalDays' | 'dayOfWeek'>>;

/**
 * Canonical signature for comparing care-plan item definitions across shifts.
 *
 * commentRequired is deliberately excluded: a not-due label is snapshotted with
 * commentRequired forced to false, so including it would make an otherwise
 * identical care plan look changed. Label config equality — commentRequired
 * included — is already guaranteed by the sourceCarePlanLabelsHash check in
 * getAutofillCandidate.
 */
export function buildShiftCarePlanItemDefinitionSignature(
  item: ShiftCarePlanItemDefinitionFields,
): string {
  return JSON.stringify({
    sourceLabelKey: item.sourceLabelKey,
    label: item.label,
    frequencyKind: item.frequencyKind,
    intervalHours: item.intervalHours ?? null,
    timesPerDay: item.timesPerDay ?? null,
    // Added only when set so signatures of pre-existing rows stay stable.
    ...(item.intervalDays != null ? { intervalDays: item.intervalDays } : {}),
    ...(item.dayOfWeek != null ? { dayOfWeek: item.dayOfWeek } : {}),
  });
}

export function sortItemsByDefinitionSignature<
  T extends ShiftCarePlanItemDefinitionFields,
>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    buildShiftCarePlanItemDefinitionSignature(a).localeCompare(
      buildShiftCarePlanItemDefinitionSignature(b),
    ),
  );
}

/** Returns true when both item lists have identical definition multiset. */
export function shiftCarePlanItemDefinitionsMatch(
  current: ShiftCarePlanItemDefinitionFields[],
  prior: ShiftCarePlanItemDefinitionFields[],
): boolean {
  if (current.length !== prior.length) {
    return false;
  }

  const sortedCurrent = sortItemsByDefinitionSignature(current);
  const sortedPrior = sortItemsByDefinitionSignature(prior);

  return sortedCurrent.every(
    (item, index) =>
      buildShiftCarePlanItemDefinitionSignature(item) ===
      buildShiftCarePlanItemDefinitionSignature(sortedPrior[index]),
  );
}
