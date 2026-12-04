import { RbacModule } from '@common/constants';

export const REPORT_SOURCE_KEYS = ['SHIFTS', 'CLIENTS', 'DSPS'] as const;

export type ReportSourceKey = (typeof REPORT_SOURCE_KEYS)[number];

/** Saved reports created before multi-dataset support have no source key. */
export const DEFAULT_REPORT_SOURCE: ReportSourceKey = 'SHIFTS';

export type ReportFieldType =
  | 'string'
  | 'date'
  | 'datetime'
  | 'boolean'
  | 'number';

export type ReportFilterOp = 'in' | 'eq' | 'between' | 'contains';

export interface ReportColumnRef {
  key: string;
  label?: string;
}

export interface ReportFilter {
  field: string;
  op: ReportFilterOp;
  value: unknown;
}

export interface ReportSort {
  field: string;
  dir: 'asc' | 'desc';
}

export interface ReportDefinition {
  /** Defaults to SHIFTS when missing (legacy saved reports). */
  source?: ReportSourceKey;
  columns: ReportColumnRef[];
  filters?: ReportFilter[];
  sort?: ReportSort[];
  groupBy?: string[];
  search?: string;
}

export interface ReportFieldDef {
  key: string;
  label: string;
  type: ReportFieldType;
  rbacModule: RbacModule;
  filterable?: boolean;
  sortable?: boolean;
  dynamic?: boolean;
}

export interface ReportSourceDef {
  key: ReportSourceKey;
  label: string;
  rbacModule: RbacModule;
  fields: ReportFieldDef[];
}

export type ModulePermissionFlags = {
  canView?: boolean;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
};

export type PermissionMap = Partial<Record<string, ModulePermissionFlags>>;

export const SHIFT_STATIC_FIELDS: ReportFieldDef[] = [
  {
    key: 'startedAt',
    label: 'Date',
    type: 'date',
    rbacModule: RbacModule.WORK,
    filterable: true,
    sortable: true,
  },
  {
    key: 'dspName',
    label: 'DSP',
    type: 'string',
    rbacModule: RbacModule.WORK,
    filterable: true,
    sortable: true,
  },
  {
    key: 'clientName',
    label: 'Client',
    type: 'string',
    rbacModule: RbacModule.WORK,
    filterable: true,
    sortable: true,
  },
  {
    key: 'clockIn',
    label: 'Clock In',
    type: 'datetime',
    rbacModule: RbacModule.WORK,
    sortable: true,
  },
  {
    key: 'clockOut',
    label: 'Clock Out',
    type: 'datetime',
    rbacModule: RbacModule.WORK,
    sortable: true,
  },
  {
    key: 'duration',
    label: 'Duration',
    type: 'string',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'address',
    label: 'Location',
    type: 'string',
    rbacModule: RbacModule.WORK,
    sortable: true,
  },
  {
    key: 'status',
    label: 'Status',
    type: 'string',
    rbacModule: RbacModule.WORK,
    filterable: true,
    sortable: true,
  },
  {
    key: 'serviceType',
    label: 'Service Type',
    type: 'string',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'documentationStatus',
    label: 'Documentation Status',
    type: 'string',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'notes',
    label: 'Notes',
    type: 'string',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'clientPresent',
    label: 'Client Present',
    type: 'boolean',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'clientPresentNote',
    label: 'Client Present Note',
    type: 'string',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'followUp',
    label: 'Follow Up',
    type: 'boolean',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'followUpNote',
    label: 'Follow Up Note',
    type: 'string',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'medicationReviewed',
    label: 'Medication Reviewed',
    type: 'boolean',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'medicationReviewedNote',
    label: 'Medication Reviewed Note',
    type: 'string',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'safetyCheck',
    label: 'Safety Check',
    type: 'boolean',
    rbacModule: RbacModule.WORK,
  },
  {
    key: 'safetyCheckNote',
    label: 'Safety Check Note',
    type: 'string',
    rbacModule: RbacModule.WORK,
  },
];

const clientField = (
  key: string,
  label: string,
  type: ReportFieldType,
  extra: Partial<ReportFieldDef> = {},
): ReportFieldDef => ({
  key,
  label,
  type,
  rbacModule: RbacModule.CLIENTS,
  ...extra,
});

/** Client (patient) dataset. Sensitive columns (tokens, password hashes) are never exposed. */
export const CLIENT_STATIC_FIELDS: ReportFieldDef[] = [
  clientField('clientName', 'Client', 'string', {
    filterable: true,
    sortable: true,
  }),
  clientField('phone', 'Phone', 'string', { sortable: true }),
  clientField('address', 'Address', 'string', { sortable: true }),
  clientField('county', 'County', 'string', { sortable: true }),
  clientField('school', 'School', 'string', { sortable: true }),
  clientField('status', 'Status', 'string', {
    filterable: true,
    sortable: true,
  }),
  clientField('primaryContactName', 'Primary Contact', 'string'),
  clientField('primaryContactPhone', 'Primary Contact Phone', 'string'),
  clientField('evvException', 'EVV Exception', 'boolean'),
  clientField('allowTwoToOneCare', 'Allow 2:1 Care', 'boolean'),
  clientField('allowThreeToOneCare', 'Allow 3:1 Care', 'boolean'),
  clientField('mileageAllowed', 'Mileage Allowed', 'boolean'),
  clientField('medicationSupportRequired', 'Medication Support', 'boolean'),
  clientField('availableHours', 'Available Hours', 'number', {
    sortable: true,
  }),
  clientField('monthlyHoursAllocation', 'Monthly Hours Allocation', 'number'),
  clientField('availableMiles', 'Available Miles', 'number'),
  clientField('monthlyMilesAllocation', 'Monthly Miles Allocation', 'number'),
  clientField('notes', 'Notes', 'string'),
  clientField('createdAt', 'Created', 'date', {
    filterable: true,
    sortable: true,
  }),
];

const dspField = (
  key: string,
  label: string,
  type: ReportFieldType,
  extra: Partial<ReportFieldDef> = {},
): ReportFieldDef => ({
  key,
  label,
  type,
  rbacModule: RbacModule.DSP_MANAGEMENT,
  ...extra,
});

/** DSP (caregiver user) dataset. Passwords, OTP and reset tokens are never exposed. */
export const DSP_STATIC_FIELDS: ReportFieldDef[] = [
  dspField('dspName', 'DSP', 'string', { filterable: true, sortable: true }),
  dspField('email', 'Email', 'string', { sortable: true }),
  dspField('phone', 'Phone', 'string'),
  dspField('address', 'Address', 'string'),
  dspField('city', 'City', 'string', { sortable: true }),
  dspField('state', 'State', 'string', { sortable: true }),
  dspField('zipCode', 'Zip Code', 'string'),
  dspField('county', 'County', 'string', { sortable: true }),
  dspField('status', 'Status', 'string', { filterable: true, sortable: true }),
  dspField('gender', 'Gender', 'string'),
  dspField('allowOneToTwoCare', 'Allow 1:2 Care', 'boolean'),
  dspField('preferredLanguage', 'Preferred Language', 'string'),
  dspField('activatedAt', 'Activated', 'date', { sortable: true }),
  dspField('createdAt', 'Created', 'date', {
    filterable: true,
    sortable: true,
  }),
];

export const STATIC_REPORT_SOURCES: ReportSourceDef[] = [
  {
    key: 'SHIFTS',
    label: 'Shifts',
    rbacModule: RbacModule.WORK,
    fields: SHIFT_STATIC_FIELDS,
  },
  {
    key: 'CLIENTS',
    label: 'Clients',
    rbacModule: RbacModule.CLIENTS,
    fields: CLIENT_STATIC_FIELDS,
  },
  {
    key: 'DSPS',
    label: 'DSPs',
    rbacModule: RbacModule.DSP_MANAGEMENT,
    fields: DSP_STATIC_FIELDS,
  },
];

export function resolveSourceKey(
  definition: Pick<ReportDefinition, 'source'> | null | undefined,
): ReportSourceKey {
  return definition?.source ?? DEFAULT_REPORT_SOURCE;
}

export const carePlanFieldKey = (sourceLabelKey: string) =>
  `carePlan.${sourceLabelKey}`;

export const isCarePlanFieldKey = (key: string) => key.startsWith('carePlan.');

export function canViewModule(
  permissions: PermissionMap | null | undefined,
  isSuperAdmin: boolean,
  module: string,
): boolean {
  if (isSuperAdmin) return true;
  return !!permissions?.[module]?.canView;
}

export function filterCatalogForPermissions(
  sources: ReportSourceDef[],
  permissions: PermissionMap | null | undefined,
  isSuperAdmin: boolean,
): ReportSourceDef[] {
  return sources
    .filter((source) =>
      canViewModule(permissions, isSuperAdmin, source.rbacModule),
    )
    .map((source) => ({
      ...source,
      fields: source.fields.filter((field) =>
        canViewModule(permissions, isSuperAdmin, field.rbacModule),
      ),
    }))
    .filter((source) => source.fields.length > 0);
}

export function allowedFieldKeys(catalog: ReportSourceDef[]): Set<string> {
  return new Set(
    catalog.flatMap((source) => source.fields.map((field) => field.key)),
  );
}

export function sanitizeDefinition(
  definition: ReportDefinition,
  catalog: ReportSourceDef[],
): ReportDefinition {
  const sourceKey = resolveSourceKey(definition);
  const source = catalog.find((item) => item.key === sourceKey);
  if (!source) {
    throw new Error('REPORT_SOURCE_NOT_ALLOWED');
  }
  const allowed = new Set(source.fields.map((field) => field.key));
  const columns = (definition.columns ?? []).filter((column) =>
    allowed.has(column.key),
  );
  if (columns.length === 0) {
    throw new Error('REPORT_COLUMNS_REQUIRED');
  }
  const filters = (definition.filters ?? []).filter((filter) =>
    allowed.has(filter.field),
  );
  const sort = (definition.sort ?? []).filter((item) =>
    allowed.has(item.field),
  );
  const groupBy = (definition.groupBy ?? []).filter((field) =>
    allowed.has(field),
  );
  return {
    source: source.key,
    columns: columns.map((column) => ({
      key: column.key,
      label:
        column.label ||
        source.fields.find((field) => field.key === column.key)?.label ||
        column.key,
    })),
    filters,
    sort,
    groupBy,
    search: definition.search?.trim() || undefined,
  };
}

export function sanitizeDashboardColumns(
  selectedKeys: string[] | undefined,
  definition: ReportDefinition,
): string[] {
  const allowed = new Set(definition.columns.map((column) => column.key));
  return (selectedKeys ?? []).filter((key) => allowed.has(key));
}
