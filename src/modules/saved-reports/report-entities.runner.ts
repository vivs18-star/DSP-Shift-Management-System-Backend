import { Brackets, Repository, SelectQueryBuilder } from 'typeorm';
import moment from 'moment';
import { Roles } from '@common/constants';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import type {
  ReportDefinition,
  ReportFieldDef,
  ReportFilter,
} from './report-definition';
import type { ReportRunResult, ReportRunRow } from './report-shifts.runner';

export type ReportScope = { dspId?: string; clientIds?: string[] | null };

const boolLabel = (value: unknown) => {
  if (value === true || value === 'true') return 'Yes';
  if (value === false || value === 'false') return 'No';
  return '';
};

const formatDate = (value?: Date | string | null) => {
  if (!value) return '';
  const parsed = moment(value);
  return parsed.isValid() ? parsed.format('MM/DD/YYYY') : '';
};

const text = (value: unknown) =>
  value === null || value === undefined ? '' : String(value);

const personName = (person?: {
  firstName?: string | null;
  lastName?: string | null;
}) => `${person?.firstName ?? ''} ${person?.lastName ?? ''}`.trim();

const asStringList = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item) => asStringList(item));
  }
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    const item = String(value).trim();
    return item ? [item] : [];
  }
  return [];
};

const selectedIds = (filter?: ReportFilter) => {
  const ids = asStringList(filter?.value);
  return ids.length > 0 && ids[0] !== 'all' ? ids : [];
};

type AnyQuery = SelectQueryBuilder<any>;

function applyDateRange(
  query: AnyQuery,
  column: string,
  filter: ReportFilter | undefined,
  prefix: string,
) {
  if (filter?.op !== 'between' || !Array.isArray(filter.value)) return;
  const [start, end] = filter.value as unknown[];
  if (start) {
    query.andWhere(`${column} >= :${prefix}Start`, {
      [`${prefix}Start`]: moment(String(start)).startOf('day').toDate(),
    });
  }
  if (end) {
    query.andWhere(`${column} <= :${prefix}End`, {
      [`${prefix}End`]: moment(String(end)).endOf('day').toDate(),
    });
  }
}

function applyOrder(
  query: AnyQuery,
  sortColumns: Record<string, string[]>,
  definition: ReportDefinition,
  fallback: string,
) {
  const groupField = definition.groupBy?.[0];
  const sort = definition.sort?.[0];
  let first = true;
  const apply = (field: string | undefined, dir: 'asc' | 'desc') => {
    const columns = field ? sortColumns[field] : undefined;
    if (!columns) return;
    const direction = dir.toUpperCase() as 'ASC' | 'DESC';
    for (const column of columns) {
      if (first) {
        query.orderBy(column, direction);
        first = false;
      } else {
        query.addOrderBy(column, direction);
      }
    }
  };
  apply(groupField, 'asc');
  if (sort?.field && sort.field !== groupField) {
    apply(sort.field, sort.dir);
  }
  if (first) {
    query.orderBy(fallback, 'ASC');
  } else {
    query.addOrderBy(fallback, 'ASC');
  }
}

function resolveColumns(
  definition: ReportDefinition,
  fields: ReportFieldDef[],
) {
  return definition.columns.map((column) => ({
    key: column.key,
    label:
      column.label ||
      fields.find((field) => field.key === column.key)?.label ||
      column.key,
  }));
}

function pickRow(
  values: Record<string, string>,
  columns: Array<{ key: string }>,
): ReportRunRow {
  const row: ReportRunRow = {};
  for (const column of columns) {
    row[column.key] = values[column.key] ?? '';
  }
  return row;
}

function paging(args: { page: number; limit: number; all?: boolean }) {
  const page = Math.max(1, args.page || 1);
  const limit = Math.min(Math.max(1, args.limit || 10), args.all ? 10000 : 100);
  return { page, limit };
}

// ---------------------------------------------------------------- Clients

export const CLIENT_SORT_COLUMNS: Record<string, string[]> = {
  clientName: ['patient.firstName', 'patient.lastName'],
  phone: ['patient.phone'],
  address: ['patient.address'],
  county: ['patient.county'],
  school: ['patient.school'],
  status: ['patient.status'],
  availableHours: ['patient.availableHours'],
  createdAt: ['patient.createdAt'],
};

export function applyClientScopeAndFilters(
  query: AnyQuery,
  filters: ReportFilter[] | undefined,
  scoped: ReportScope,
) {
  if (scoped.dspId) {
    query.andWhere(
      'patient.id IN (SELECT cp.patient_id FROM caregiver_patient cp WHERE cp.user_id = :scopedDspId AND cp.deleted_at IS NULL)',
      { scopedDspId: scoped.dspId },
    );
  }

  const requested = selectedIds(
    filters?.find((filter) => filter.field === 'clientName'),
  );
  if (scoped.clientIds) {
    const clientIds =
      requested.length > 0
        ? requested.filter((id) => scoped.clientIds!.includes(id))
        : scoped.clientIds;
    if (clientIds.length === 0) {
      query.andWhere('1 = 0');
    } else {
      query.andWhere('patient.id IN (:...clientIds)', { clientIds });
    }
  } else if (requested.length > 0) {
    query.andWhere('patient.id IN (:...clientIds)', { clientIds: requested });
  }

  const statuses = asStringList(
    filters?.find((filter) => filter.field === 'status')?.value,
  );
  if (statuses.length > 0) {
    query.andWhere('patient.status IN (:...statuses)', { statuses });
  }

  applyDateRange(
    query,
    'patient.createdAt',
    filters?.find((filter) => filter.field === 'createdAt'),
    'created',
  );
}

export function mapClientRow(patient: Patient): Record<string, string> {
  return {
    clientName: personName(patient),
    phone: text(patient.phone),
    address: text(patient.address),
    county: text(patient.county),
    school: text(patient.school),
    status: text(patient.status),
    primaryContactName: text(patient.primaryContactName),
    primaryContactPhone: text(patient.primaryContactPhone),
    evvException: boolLabel(patient.evvException),
    allowTwoToOneCare: boolLabel(patient.allowTwoToOneCare),
    allowThreeToOneCare: boolLabel(patient.allowThreeToOneCare),
    mileageAllowed: boolLabel(patient.mileageAllowed),
    medicationSupportRequired: boolLabel(patient.medicationSupportRequired),
    availableHours: text(patient.availableHours),
    monthlyHoursAllocation: text(patient.monthlyHoursAllocation),
    availableMiles: text(patient.availableMiles),
    monthlyMilesAllocation: text(patient.monthlyMilesAllocation),
    notes: text(patient.notes),
    createdAt: formatDate(patient.createdAt),
  };
}

export async function runClientsReport(args: {
  patientRepo: Repository<Patient>;
  orgId: string;
  definition: ReportDefinition;
  fields: ReportFieldDef[];
  scoped: ReportScope;
  page: number;
  limit: number;
  all?: boolean;
}): Promise<ReportRunResult> {
  const { page, limit } = paging(args);
  const { definition } = args;
  const query = args.patientRepo
    .createQueryBuilder('patient')
    .where('patient.orgId = :orgId', { orgId: args.orgId })
    .andWhere('patient.deletedAt IS NULL');

  applyClientScopeAndFilters(query, definition.filters, args.scoped);

  if (definition.search?.trim()) {
    const search = `%${definition.search.trim()}%`;
    query.andWhere(
      new Brackets((qb) => {
        qb.where('patient.firstName ILIKE :search', { search })
          .orWhere('patient.lastName ILIKE :search', { search })
          .orWhere('patient.phone ILIKE :search', { search })
          .orWhere('patient.address ILIKE :search', { search })
          .orWhere('patient.county ILIKE :search', { search })
          .orWhere('patient.status ILIKE :search', { search })
          .orWhere('patient.notes ILIKE :search', { search });
      }),
    );
  }

  applyOrder(query, CLIENT_SORT_COLUMNS, definition, 'patient.id');

  const total = await query.getCount();
  if (args.all) {
    query.take(limit);
  } else {
    query.skip((page - 1) * limit).take(limit);
  }
  const patients = await query.getMany();
  const columns = resolveColumns(definition, args.fields);
  return {
    columns,
    rows: patients.map((patient) => pickRow(mapClientRow(patient), columns)),
    total,
    page,
    limit: args.all ? patients.length : limit,
  };
}

// ---------------------------------------------------------------- DSPs

export const DSP_SORT_COLUMNS: Record<string, string[]> = {
  dspName: ['dsp.firstName', 'dsp.lastName'],
  email: ['dsp.email'],
  city: ['dsp.city'],
  state: ['dsp.state'],
  county: ['dsp.county'],
  status: ['dsp.status'],
  activatedAt: ['dsp.activatedAt'],
  createdAt: ['dsp.createdAt'],
};

export function applyDspScopeAndFilters(
  query: AnyQuery,
  filters: ReportFilter[] | undefined,
  scoped: ReportScope,
) {
  const requested = selectedIds(
    filters?.find((filter) => filter.field === 'dspName'),
  );
  if (scoped.dspId) {
    query.andWhere('dsp.id = :scopedDspId', { scopedDspId: scoped.dspId });
  } else if (requested.length > 0) {
    query.andWhere('dsp.id IN (:...dspIds)', { dspIds: requested });
  }

  if (scoped.clientIds) {
    if (scoped.clientIds.length === 0) {
      query.andWhere('1 = 0');
    } else {
      query.andWhere(
        'dsp.id IN (SELECT cp.user_id FROM caregiver_patient cp WHERE cp.patient_id IN (:...scopedClientIds) AND cp.deleted_at IS NULL)',
        { scopedClientIds: scoped.clientIds },
      );
    }
  }

  const statuses = asStringList(
    filters?.find((filter) => filter.field === 'status')?.value,
  );
  if (statuses.length > 0) {
    query.andWhere('dsp.status IN (:...statuses)', { statuses });
  }

  applyDateRange(
    query,
    'dsp.createdAt',
    filters?.find((filter) => filter.field === 'createdAt'),
    'created',
  );
}

export function mapDspRow(user: User): Record<string, string> {
  return {
    dspName: personName(user),
    email: text(user.email),
    phone: text(user.phone),
    address: text(user.address),
    city: text(user.city),
    state: text(user.state),
    zipCode: text(user.zipCode),
    county: text(user.county),
    status: text(user.status),
    gender: text(user.gender),
    allowOneToTwoCare: boolLabel(user.allowOneToTwoCare),
    preferredLanguage: text(user.preferredLanguage),
    activatedAt: formatDate(user.activatedAt),
    createdAt: formatDate(user.createdAt),
  };
}

export async function runDspsReport(args: {
  userRepo: Repository<User>;
  orgId: string;
  definition: ReportDefinition;
  fields: ReportFieldDef[];
  scoped: ReportScope;
  page: number;
  limit: number;
  all?: boolean;
}): Promise<ReportRunResult> {
  const { page, limit } = paging(args);
  const { definition } = args;
  const query = args.userRepo
    .createQueryBuilder('dsp')
    .innerJoin('dsp.role', 'role')
    .innerJoin('dsp.userOrgs', 'userOrg')
    .where('userOrg.orgId = :orgId', { orgId: args.orgId })
    .andWhere('role.slug = :dspSlug', { dspSlug: Roles.DSP })
    .andWhere('dsp.deletedAt IS NULL');

  applyDspScopeAndFilters(query, definition.filters, args.scoped);

  if (definition.search?.trim()) {
    const search = `%${definition.search.trim()}%`;
    query.andWhere(
      new Brackets((qb) => {
        qb.where('dsp.firstName ILIKE :search', { search })
          .orWhere('dsp.lastName ILIKE :search', { search })
          .orWhere('dsp.email ILIKE :search', { search })
          .orWhere('dsp.phone ILIKE :search', { search })
          .orWhere('dsp.city ILIKE :search', { search })
          .orWhere('dsp.county ILIKE :search', { search });
      }),
    );
  }

  applyOrder(query, DSP_SORT_COLUMNS, definition, 'dsp.id');

  const total = await query.getCount();
  if (args.all) {
    query.take(limit);
  } else {
    query.skip((page - 1) * limit).take(limit);
  }
  const users = await query.getMany();
  const columns = resolveColumns(definition, args.fields);
  return {
    columns,
    rows: users.map((user) => pickRow(mapDspRow(user), columns)),
    total,
    page,
    limit: args.all ? users.length : limit,
  };
}
