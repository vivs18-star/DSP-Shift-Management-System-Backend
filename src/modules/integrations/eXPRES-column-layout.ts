export const eXPRES_DATA_FIELDS = [
  { id: 'client', label: 'Client' },
  { id: 'date', label: 'Date of service' },
  { id: 'dsp', label: 'DSP' },
  { id: 'externalValue', label: 'External Value' },
  { id: 'internalValue', label: 'Internal Value' },
  { id: 'units', label: 'Units' },
  { id: 'gpsIn', label: 'GPS In' },
  { id: 'gpsOut', label: 'GPS Out' },
  { id: 'clockIn', label: 'Clock In' },
  { id: 'clockOut', label: 'Clock Out' },
] as const;

export type eXPRESDataFieldId = (typeof eXPRES_DATA_FIELDS)[number]['id'];

export type eXPRESColumnLayoutItem =
  | { id: string; kind: 'data'; field: eXPRESDataFieldId }
  | { id: string; kind: 'expres'; label: string; code: string | null };

export const LEGACY_EXPRES_FIELD_LABELS: Record<string, string> = {
  'service-code': 'Service code',
  'secondary-code': 'Secondary code',
  'mileage-code': 'Mileage code',
};

/** @deprecated Prefer column layout. Kept for legacy templates and tests. */
export const eXPRES_TEMPLATE_FIELDS = [
  { id: 'service-code', label: 'Service code' },
  { id: 'secondary-code', label: 'Secondary code' },
  { id: 'mileage-code', label: 'Mileage code' },
] as const;

const DATA_FIELD_IDS = new Set<string>(
  eXPRES_DATA_FIELDS.map((field) => field.id),
);

/** Data columns historically always prepended to CSV exports. */
export const LEGACY_DATA_COLUMNS: eXPRESColumnLayoutItem[] = [
  { id: 'client', kind: 'data', field: 'client' },
  { id: 'date', kind: 'data', field: 'date' },
  { id: 'dsp', kind: 'data', field: 'dsp' },
  { id: 'externalValue', kind: 'data', field: 'externalValue' },
  { id: 'internalValue', kind: 'data', field: 'internalValue' },
  { id: 'units', kind: 'data', field: 'units' },
];

export const DEFAULT_COLUMN_LAYOUT: eXPRESColumnLayoutItem[] = [
  ...LEGACY_DATA_COLUMNS,
  { id: 'gpsIn', kind: 'data', field: 'gpsIn' },
  { id: 'gpsOut', kind: 'data', field: 'gpsOut' },
  {
    id: 'service-code',
    kind: 'expres',
    label: 'Service code',
    code: null,
  },
  {
    id: 'secondary-code',
    kind: 'expres',
    label: 'Secondary code',
    code: null,
  },
  {
    id: 'mileage-code',
    kind: 'expres',
    label: 'Mileage code',
    code: null,
  },
];

export function iseXPRESDataFieldId(value: string): value is eXPRESDataFieldId {
  return DATA_FIELD_IDS.has(value);
}

export function getDataFieldLabel(field: eXPRESDataFieldId): string {
  return eXPRES_DATA_FIELDS.find((item) => item.id === field)?.label ?? field;
}

export function getColumnLabel(column: eXPRESColumnLayoutItem): string {
  if (column.kind === 'data') return getDataFieldLabel(column.field);
  return column.label.trim() || column.id;
}

export function fieldMappingsFromColumnLayout(
  columnLayout: eXPRESColumnLayoutItem[],
): Record<string, string> {
  return Object.fromEntries(
    columnLayout
      .filter(
        (
          column,
        ): column is Extract<eXPRESColumnLayoutItem, { kind: 'expres' }> =>
          column.kind === 'expres' && Boolean(column.code),
      )
      .map((column) => [column.id, column.code as string]),
  );
}

export function synthesizeColumnLayout(
  fieldMappings: Record<string, string> = {},
  columnLayout?: eXPRESColumnLayoutItem[] | null,
): eXPRESColumnLayoutItem[] {
  if (columnLayout?.length) {
    return columnLayout.map((column) =>
      column.kind === 'data'
        ? { id: column.id, kind: 'data', field: column.field }
        : {
            id: column.id,
            kind: 'expres',
            label:
              column.label ||
              LEGACY_EXPRES_FIELD_LABELS[column.id] ||
              column.id,
            // Prefer explicit layout code (including null = cleared).
            // Only fall back to fieldMappings when code is omitted.
            code:
              column.code !== undefined
                ? column.code
                : (fieldMappings[column.id] ?? null),
          },
    );
  }

  const expresColumns = Object.entries(fieldMappings).map(([id, code]) => ({
    id,
    kind: 'expres' as const,
    label: LEGACY_EXPRES_FIELD_LABELS[id] ?? id,
    code,
  }));

  if (!expresColumns.length) {
    return DEFAULT_COLUMN_LAYOUT.map((column) => ({ ...column }));
  }

  // Preserve the historical CSV shape for templates saved before columnLayout.
  return [
    ...LEGACY_DATA_COLUMNS.map((column) => ({ ...column })),
    ...expresColumns,
  ];
}

export function validateColumnLayout(
  columnLayout: unknown,
): columnLayout is eXPRESColumnLayoutItem[] {
  if (!Array.isArray(columnLayout) || columnLayout.length === 0) return false;

  const seenIds = new Set<string>();
  for (const item of columnLayout) {
    if (!item || typeof item !== 'object') return false;
    const column = item as Record<string, unknown>;
    if (typeof column.id !== 'string' || !column.id.trim()) return false;
    if (seenIds.has(column.id)) return false;
    seenIds.add(column.id);

    if (column.kind === 'data') {
      if (
        typeof column.field !== 'string' ||
        !iseXPRESDataFieldId(column.field)
      ) {
        return false;
      }
      continue;
    }

    if (column.kind === 'expres') {
      if (typeof column.label !== 'string') return false;
      if (
        column.code != null &&
        (typeof column.code !== 'string' || !column.code.trim())
      ) {
        return false;
      }
      continue;
    }

    return false;
  }

  return true;
}
