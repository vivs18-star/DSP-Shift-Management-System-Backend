import { normalizeHeader, toCsv } from './csv.util';

/** Entities that can be bulk imported, in the order they must be imported. */
export enum ImportEntity {
  DSP = 'dsp',
  CARE_COORDINATOR = 'care-coordinator',
  CLIENT = 'client',
  RESPONSIBLE_PARTY = 'responsible-party',
}

export type ImportColumnKind = 'string' | 'number' | 'boolean' | 'list';

export interface ImportColumn {
  /** Exact header name used in the CSV (case / spaces / `*` are ignored when matching). */
  key: string;
  required: boolean;
  kind: ImportColumnKind;
  description: string;
  example: string;
}

export interface ImportTemplate {
  entity: ImportEntity;
  label: string;
  /** 1-based import order; parents must exist before children link to them. */
  order: number;
  description: string;
  columns: ImportColumn[];
}

/** Separator for multi-value cells (`documents`, `dspEmails`, `clientPhones`). */
export const LIST_SEPARATOR = ';';

export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_DOCUMENTS = 100;
/** Per-document cap for bulk import (documents are held in memory). */
export const MAX_IMPORT_FILE_BYTES = 25 * 1024 * 1024;
export const BULK_IMPORT_FILE_TAG = 'bulk-import';

const PHONE_HINT =
  'Format +<country-code> 123-456-7890 or +<country-code>-123-456-7890';

const DOCUMENTS_COLUMN: ImportColumn = {
  key: 'documents',
  required: false,
  kind: 'list',
  description:
    'File names (separated by ";") of documents uploaded in the same request under the "documents" field. Each file is attached to this record.',
  example: 'id-card.pdf;certificate.pdf',
};

function col(
  key: string,
  required: boolean,
  description: string,
  example: string,
  kind: ImportColumnKind = 'string',
): ImportColumn {
  return { key, required, kind, description, example };
}

const PERSON_ADDRESS_COLUMNS: ImportColumn[] = [
  col('address', true, 'Street address', '123 Main St'),
  col('city', true, 'City', 'Portland'),
  col('zipCode', true, 'ZIP / postal code', '97201'),
  col('state', true, 'State', 'Oregon'),
  col('county', false, 'County', 'Multnomah'),
];

export const IMPORT_TEMPLATES: ImportTemplate[] = [
  {
    entity: ImportEntity.DSP,
    label: 'DSPs',
    order: 1,
    description:
      'Direct Support Professionals. Import first: clients link to DSPs by email.',
    columns: [
      col('firstName', true, 'First name', 'Jane'),
      col('lastName', true, 'Last name', 'Doe'),
      col('email', true, 'Login email (unique)', 'jane.doe@example.com'),
      col('phone', true, `Phone. ${PHONE_HINT}`, '+1 503-555-0101'),
      ...PERSON_ADDRESS_COLUMNS,
      col('gender', true, 'MALE, FEMALE or OTHER', 'FEMALE'),
      col('dateOfBirth', true, 'Date of birth (YYYY-MM-DD)', '1990-04-21'),
      col(
        'allowOneToTwoCare',
        false,
        'true / false — DSP may provide 1 to 2 care',
        'false',
        'boolean',
      ),
      DOCUMENTS_COLUMN,
    ],
  },
  {
    entity: ImportEntity.CARE_COORDINATOR,
    label: 'Care Coordinators',
    order: 2,
    description:
      'Care coordinators / case managers. Import before clients: clients link to a coordinator by email.',
    columns: [
      col('firstName', true, 'First name', 'Sam'),
      col('lastName', true, 'Last name', 'Lee'),
      col(
        'email',
        true,
        'Email (unique in organization)',
        'sam.lee@example.com',
      ),
      col('phone', true, `Phone. ${PHONE_HINT}`, '+1 503-555-0102'),
      col(
        'type',
        true,
        'CARE_SUPPORT, CUSTODIAL, CLINICAL, ADMINISTRATIVE or SUPER_DSP',
        'CARE_SUPPORT',
      ),
      ...PERSON_ADDRESS_COLUMNS,
      DOCUMENTS_COLUMN,
    ],
  },
  {
    entity: ImportEntity.CLIENT,
    label: 'Clients',
    order: 3,
    description:
      'Clients. Import after DSPs and care coordinators. Client phone numbers must be unique; responsible parties link to clients by phone.',
    columns: [
      col('firstName', true, 'First name', 'Alex'),
      col('lastName', true, 'Last name', 'Smith'),
      col('phone', true, `Phone (unique). ${PHONE_HINT}`, '+1 503-555-0103'),
      col('address', true, 'Street address', '456 Oak Ave, Portland, OR 97202'),
      col('buildingNumber', false, 'Building number', '2'),
      col('apartmentNumber', false, 'Apartment number', '12B'),
      col('county', false, 'County', 'Multnomah'),
      col('school', false, 'School', ''),
      col('status', false, 'ACTIVE, INACTIVE or PENDING', 'ACTIVE'),
      col('notes', false, 'Notes', ''),
      col('availableHours', true, 'Available hours', '40', 'number'),
      col(
        'monthlyHoursAllocation',
        false,
        'Hours restored on each monthly reset',
        '40',
        'number',
      ),
      col(
        'dateOfService',
        false,
        'Date of service (YYYY-MM-DD); hours reset on this day each month',
        '2026-01-01',
      ),
      col('availableMiles', false, 'Available miles', '100', 'number'),
      col(
        'monthlyMilesAllocation',
        false,
        'Miles restored on each monthly reset',
        '100',
        'number',
      ),
      col('mileageAllowed', false, 'true / false', 'false', 'boolean'),
      col('evvException', false, 'true / false', 'false', 'boolean'),
      col('allowTwoToOneCare', false, 'true / false', 'false', 'boolean'),
      col('allowThreeToOneCare', false, 'true / false', 'false', 'boolean'),
      col(
        'medicationSupportRequired',
        false,
        'true / false',
        'false',
        'boolean',
      ),
      col('primaryContactName', false, 'Primary contact name', 'Pat Smith'),
      col(
        'primaryContactPhone',
        false,
        `Primary contact phone. ${PHONE_HINT}`,
        '+1 503-555-0104',
      ),
      col(
        'dspEmails',
        false,
        'Emails (separated by ";") of already imported DSPs assigned to the client',
        'jane.doe@example.com',
        'list',
      ),
      col(
        'careCoordinatorEmail',
        false,
        'Email of an already imported care coordinator',
        'sam.lee@example.com',
      ),
      DOCUMENTS_COLUMN,
    ],
  },
  {
    entity: ImportEntity.RESPONSIBLE_PARTY,
    label: 'Responsible Parties',
    order: 4,
    description:
      'Designated Representatives / responsible parties. Import last: they link to already imported clients by client phone.',
    columns: [
      col('firstName', true, 'First name', 'Chris'),
      col('lastName', true, 'Last name', 'Smith'),
      col('email', true, 'Login email (unique)', 'chris.smith@example.com'),
      col('phone', true, `Phone. ${PHONE_HINT}`, '+1 503-555-0105'),
      ...PERSON_ADDRESS_COLUMNS,
      col(
        'clientPhones',
        false,
        'Phones (separated by ";") of already imported clients this person represents',
        '+1 503-555-0103',
        'list',
      ),
      DOCUMENTS_COLUMN,
    ],
  },
];

export function isImportEntity(value: unknown): value is ImportEntity {
  return (
    typeof value === 'string' &&
    (Object.values(ImportEntity) as string[]).includes(value)
  );
}

export function getImportTemplate(entity: ImportEntity): ImportTemplate {
  const template = IMPORT_TEMPLATES.find((t) => t.entity === entity);
  if (!template) {
    throw new Error(`Unknown import entity: ${String(entity)}`);
  }
  return template;
}

/** Header cell as written in downloadable templates: required columns end with `*`. */
export function templateHeader(column: ImportColumn): string {
  return column.required ? `${column.key}*` : column.key;
}

export function buildTemplateCsv(
  entity: ImportEntity,
  includeExample = false,
): string {
  const { columns } = getImportTemplate(entity);
  const rows: string[][] = [columns.map(templateHeader)];
  if (includeExample) {
    rows.push(columns.map((c) => c.example));
  }
  return toCsv(rows);
}

export interface ResolvedHeaders {
  /** Column key → index in the CSV row. */
  indexByKey: Map<string, number>;
  missingRequired: string[];
  unknown: string[];
}

export function resolveHeaders(
  entity: ImportEntity,
  headerRow: string[],
): ResolvedHeaders {
  const { columns } = getImportTemplate(entity);
  const byNormalized = new Map(columns.map((c) => [normalizeHeader(c.key), c]));
  const indexByKey = new Map<string, number>();
  const unknown: string[] = [];

  headerRow.forEach((raw, index) => {
    if (!raw.trim()) return;
    const column = byNormalized.get(normalizeHeader(raw));
    if (!column) {
      unknown.push(raw.trim());
      return;
    }
    if (!indexByKey.has(column.key)) {
      indexByKey.set(column.key, index);
    }
  });

  const missingRequired = columns
    .filter((c) => c.required && !indexByKey.has(c.key))
    .map((c) => c.key);

  return { indexByKey, missingRequired, unknown };
}

export type ImportRowValues = Record<
  string,
  string | number | boolean | string[] | undefined
>;

function parseBoolean(raw: string): boolean | string {
  const v = raw.trim().toLowerCase();
  if (['true', 'yes', 'y', '1'].includes(v)) return true;
  if (['false', 'no', 'n', '0'].includes(v)) return false;
  return raw;
}

function parseNumber(raw: string): number | string {
  const n = Number(raw.trim().replace(/,/g, ''));
  return Number.isFinite(n) ? n : raw;
}

export function splitList(raw: string): string[] {
  return raw
    .split(LIST_SEPARATOR)
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * Typed values for one CSV row. Empty cells become `undefined`.
 * Unparseable numbers / booleans stay as the raw string so DTO validation
 * reports them instead of silently dropping them.
 */
export function readRowValues(
  entity: ImportEntity,
  headers: ResolvedHeaders,
  row: string[],
): ImportRowValues {
  const { columns } = getImportTemplate(entity);
  const values: ImportRowValues = {};
  for (const column of columns) {
    const index = headers.indexByKey.get(column.key);
    if (index === undefined) continue;
    const raw = (row[index] ?? '').trim();
    if (!raw) continue;
    switch (column.kind) {
      case 'boolean':
        values[column.key] = parseBoolean(raw);
        break;
      case 'number':
        values[column.key] = parseNumber(raw);
        break;
      case 'list':
        values[column.key] = splitList(raw);
        break;
      default:
        values[column.key] = raw;
    }
  }
  return values;
}
