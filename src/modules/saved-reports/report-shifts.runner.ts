import { Repository } from 'typeorm';
import moment from 'moment';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import {
  carePlanFieldKey,
  isCarePlanFieldKey,
  type ReportDefinition,
  type ReportFieldDef,
  type ReportFilter,
} from './report-definition';

export type ReportRunRow = Record<string, string>;

export type ReportRunResult = {
  columns: Array<{ key: string; label: string }>;
  rows: ReportRunRow[];
  total: number;
  page: number;
  limit: number;
};

const boolLabel = (value: unknown) => {
  if (value === true || value === 'true') return 'Yes';
  if (value === false || value === 'false') return 'No';
  return '';
};

const personName = (person?: {
  firstName?: string | null;
  lastName?: string | null;
}) => `${person?.firstName ?? ''} ${person?.lastName ?? ''}`.trim();

const formatDate = (value?: Date | string | null) => {
  if (!value) return '';
  return moment(value).format('MM/DD/YYYY');
};

const formatTime = (value?: Date | string | null) => {
  if (!value) return '';
  return moment(value).format('h:mm A');
};

const formatDuration = (
  startedAt?: Date | string | null,
  endedAt?: Date | string | null,
) => {
  if (!startedAt || !endedAt) return '';
  const start = moment(startedAt);
  const end = moment(endedAt);
  if (!start.isValid() || !end.isValid() || end.isBefore(start)) return '';
  const minutes = end.diff(start, 'minutes');
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
};

export function applyShiftOrder(
  query: ReturnType<Repository<Visit>['createQueryBuilder']>,
  field: string | undefined,
  dir: 'asc' | 'desc',
  first: boolean,
) {
  if (!field) return false;
  const direction = dir.toUpperCase() as 'ASC' | 'DESC';
  const apply = (column: string) =>
    first
      ? query.orderBy(column, direction)
      : query.addOrderBy(column, direction);

  if (field === 'dspName') {
    apply('dsp.firstName');
    query.addOrderBy('dsp.lastName', direction);
    return true;
  }
  if (field === 'clientName') {
    apply('patient.firstName');
    query.addOrderBy('patient.lastName', direction);
    return true;
  }
  if (field === 'clockIn' || field === 'startedAt') {
    apply('visit.startedAt');
    return true;
  }
  if (field === 'clockOut') {
    apply('visit.endedAt');
    return true;
  }
  if (field === 'status') {
    apply('visit.status');
    return true;
  }
  if (field === 'address') {
    apply('visit.address');
    return true;
  }
  return false;
}

const asStringList = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item) => asStringList(item));
  }
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    const text = String(value).trim();
    return text ? [text] : [];
  }
  return [];
};

export function applyShiftFilters(
  query: ReturnType<Repository<Visit>['createQueryBuilder']>,
  filters: ReportFilter[] | undefined,
  scoped: { dspId?: string; clientIds?: string[] | null },
) {
  const dspFilter = filters?.find((filter) => filter.field === 'dspName');
  const clientFilter = filters?.find((filter) => filter.field === 'clientName');
  const dateFilter = filters?.find((filter) => filter.field === 'startedAt');
  const statusFilter = filters?.find((filter) => filter.field === 'status');

  const requestedDspIds = asStringList(dspFilter?.value);
  if (scoped.dspId) {
    query.andWhere('visit.dspId = :scopedDspId', { scopedDspId: scoped.dspId });
  } else if (requestedDspIds.length > 0 && requestedDspIds[0] !== 'all') {
    query.andWhere('visit.dspId IN (:...dspIds)', { dspIds: requestedDspIds });
  }

  const requestedClientIds = asStringList(clientFilter?.value);
  if (scoped.clientIds) {
    if (scoped.clientIds.length === 0) {
      query.andWhere('1 = 0');
    } else {
      const clientIds =
        requestedClientIds.length > 0 && requestedClientIds[0] !== 'all'
          ? requestedClientIds.filter((id) => scoped.clientIds!.includes(id))
          : scoped.clientIds;
      if (clientIds.length === 0) {
        query.andWhere('1 = 0');
      } else {
        query.andWhere('visit.clientId IN (:...clientIds)', { clientIds });
      }
    }
  } else if (requestedClientIds.length > 0 && requestedClientIds[0] !== 'all') {
    query.andWhere('visit.clientId IN (:...clientIds)', {
      clientIds: requestedClientIds,
    });
  }

  if (dateFilter?.op === 'between' && Array.isArray(dateFilter.value)) {
    const [start, end] = dateFilter.value;
    if (start) {
      query.andWhere(
        'COALESCE(visit.dateOfService, visit.startedAt) >= :startDate',
        { startDate: moment(String(start)).startOf('day').toDate() },
      );
    }
    if (end) {
      query.andWhere(
        'COALESCE(visit.dateOfService, visit.startedAt) <= :endDate',
        { endDate: moment(String(end)).endOf('day').toDate() },
      );
    }
  }

  const statuses = asStringList(statusFilter?.value);
  if (statuses.length > 0) {
    query.andWhere('visit.status IN (:...statuses)', { statuses });
  }
}

export function formatCarePlanValue(item?: ShiftCarePlanItem | null): string {
  if (!item) return '';
  const parts = [item.status];
  if (item.comment?.trim()) {
    parts.push(item.comment.trim());
  }
  if (item.completedAt) {
    parts.push(moment(item.completedAt).format('MM/DD/YYYY h:mm A'));
  }
  return parts.filter(Boolean).join(' — ');
}

export function mapShiftRow(
  visit: Visit,
  columns: Array<{ key: string; label: string }>,
  carePlanByKey: Map<string, ShiftCarePlanItem>,
): ReportRunRow {
  const values: Record<string, string> = {
    startedAt: formatDate(visit.startedAt),
    dspName: personName(visit.dsp),
    clientName: personName(visit.patient),
    clockIn: formatTime(visit.startedAt),
    clockOut: formatTime(visit.endedAt),
    duration: formatDuration(visit.startedAt, visit.endedAt),
    address: typeof visit.address === 'string' ? visit.address : '',
    status: visit.status ?? (visit.draft ? 'DRAFT' : ''),
    serviceType: visit.serviceType ?? '',
    documentationStatus: visit.documentationStatus ?? '',
    notes: visit.notes ?? '',
    clientPresent: boolLabel(visit.clientPresent),
    clientPresentNote: visit.clientPresentNote ?? '',
    followUp: boolLabel(visit.followUp),
    followUpNote: visit.followUpNote ?? '',
    medicationReviewed: boolLabel(visit.medicationReviewed),
    medicationReviewedNote: visit.medicationReviewedNote ?? '',
    safetyCheck: boolLabel(visit.safetyCheck),
    safetyCheckNote: visit.safetyCheckNote ?? '',
  };

  const row: ReportRunRow = {};
  for (const column of columns) {
    if (isCarePlanFieldKey(column.key)) {
      row[column.key] = formatCarePlanValue(carePlanByKey.get(column.key));
    } else {
      row[column.key] = values[column.key] ?? '';
    }
  }
  return row;
}

export async function runShiftsReport(args: {
  visitRepo: Repository<Visit>;
  carePlanItemRepo: Repository<ShiftCarePlanItem>;
  orgId: string;
  definition: ReportDefinition;
  dynamicFields: ReportFieldDef[];
  scoped: { dspId?: string; clientIds?: string[] | null };
  page: number;
  limit: number;
  all?: boolean;
}): Promise<ReportRunResult> {
  const { visitRepo, carePlanItemRepo, orgId, definition, scoped } = args;
  const page = Math.max(1, args.page || 1);
  const limit = Math.min(Math.max(1, args.limit || 10), args.all ? 10000 : 100);

  const query = visitRepo
    .createQueryBuilder('visit')
    .leftJoinAndSelect('visit.dsp', 'dsp')
    .leftJoinAndSelect('visit.patient', 'patient')
    .where('visit.orgId = :orgId', { orgId });

  applyShiftFilters(query, definition.filters, scoped);

  if (definition.search?.trim()) {
    const search = `%${definition.search.trim()}%`;
    query.andWhere(
      `(
        visit.notes ILIKE :search
        OR visit.address ILIKE :search
        OR visit.status ILIKE :search
        OR dsp.firstName ILIKE :search
        OR dsp.lastName ILIKE :search
        OR patient.firstName ILIKE :search
        OR patient.lastName ILIKE :search
      )`,
      { search },
    );
  }

  const groupField = definition.groupBy?.[0];
  const sort = definition.sort?.[0];
  let hasOrder = applyShiftOrder(query, groupField, 'asc', true);
  if (sort?.field && sort.field !== groupField) {
    hasOrder =
      applyShiftOrder(query, sort.field, sort.dir, !hasOrder) || hasOrder;
  }
  if (!hasOrder) {
    query.orderBy('visit.startedAt', 'DESC');
  } else if (groupField !== 'startedAt' && sort?.field !== 'startedAt') {
    query.addOrderBy('visit.startedAt', 'DESC');
  }

  const total = await query.getCount();
  if (!args.all) {
    query.skip((page - 1) * limit).take(limit);
  } else {
    query.take(limit);
  }
  const visits = await query.getMany();

  const carePlanColumns = definition.columns.filter((column) =>
    isCarePlanFieldKey(column.key),
  );
  const itemsByVisit = new Map<string, Map<string, ShiftCarePlanItem>>();
  if (carePlanColumns.length > 0 && visits.length > 0) {
    const items = await carePlanItemRepo
      .createQueryBuilder('item')
      .where('item.visitId IN (:...visitIds)', {
        visitIds: visits.map((visit) => visit.id),
      })
      .getMany();
    for (const item of items) {
      const key = carePlanFieldKey(item.sourceLabelKey);
      if (!itemsByVisit.has(item.visitId)) {
        itemsByVisit.set(item.visitId, new Map());
      }
      itemsByVisit.get(item.visitId)!.set(key, item);
    }
  }

  const columns = definition.columns.map((column) => ({
    key: column.key,
    label:
      column.label ||
      args.dynamicFields.find((field) => field.key === column.key)?.label ||
      column.key,
  }));

  return {
    columns,
    rows: visits.map((visit) =>
      mapShiftRow(
        visit,
        columns,
        itemsByVisit.get(visit.id) ?? new Map<string, ShiftCarePlanItem>(),
      ),
    ),
    total,
    page,
    limit: args.all ? visits.length : limit,
  };
}
