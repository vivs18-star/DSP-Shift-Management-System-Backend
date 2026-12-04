/** Allowed `sortOrder` query values for list endpoints. */
export const LIST_SORT_ORDERS = ['ASC', 'DESC'] as const;
export type ListSortOrder = (typeof LIST_SORT_ORDERS)[number];

export const ACTIVITY_LOG_LIST_SORT_COLUMNS = [
  'createdAt',
  'action',
  'resource',
  'description',
  'status',
] as const;

export const USER_LIST_SORT_COLUMNS = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'role',
  'status',
  'createdAt',
  'updatedAt',
] as const;

/** Visit list (`GET /visit`) sort keys — includes UI aliases handled in the service. */
export const VISIT_LIST_SORT_COLUMNS = [
  'createdAt',
  'updatedAt',
  'startedAt',
  'endedAt',
  'dateOfService',
  'status',
  'serviceType',
  'documentationStatus',
  'draft',
  'address',
  'notes',
  'dsp',
  'caregiver',
  'patient',
  'client',
  'totalHours',
] as const;

/** Patient list (`GET /patient`) sort keys — includes UI aliases handled in the service. */
export const PATIENT_LIST_SORT_COLUMNS = [
  'firstName',
  'lastName',
  'phone',
  'address',
  'status',
  'availableHours',
  'dateOfService',
  'county',
  'createdAt',
  'updatedAt',
  'dsp',
  'caregiver',
  'patient',
] as const;
