import { VisitBreakInterval } from '@modules/visit/entities/visit-break-interval.entity';
import { escapeCsvCell } from '@common/utils/csv-safe.util';
import {
  StaffingProvider,
  StaffingRatio,
} from '@modules/visit/entities/care-staffing-interval.entity';
import {
  netIntervalMs,
  toBreakRanges,
} from '@modules/visit/interval-overlap.util';
import {
  eXPRESColumnLayoutItem,
  getColumnLabel,
  synthesizeColumnLayout,
} from './eXPRES-column-layout';

export {
  eXPRES_TEMPLATE_FIELDS,
  synthesizeColumnLayout,
  fieldMappingsFromColumnLayout,
} from './eXPRES-column-layout';
export type { eXPRESColumnLayoutItem } from './eXPRES-column-layout';

export const eXPRES_INTERNAL_VALUES: Readonly<Record<string, string>> = {
  NA: '1:1',
  ZC: '2:1 Same Agency',
  ZE: '2:1 Separate Agencies',
  R3: '3:1 Support',
  RB: '1:2 Support',
  WE: 'Community Mileage',
  WD: 'To/From Work Mileage',
};

export function calculateServiceUnits(
  visit: {
    scheduledStartAt?: Date | string | null;
    scheduledEndAt?: Date | string | null;
    startedAt?: Date | string | null;
    endedAt?: Date | string | null;
  },
  breaks: Pick<VisitBreakInterval, 'startedAt' | 'endedAt'>[] = [],
): number {
  const hasCompleteSchedule =
    Boolean(visit.scheduledStartAt) && Boolean(visit.scheduledEndAt);
  const start = hasCompleteSchedule ? visit.scheduledStartAt : visit.startedAt;
  const end = hasCompleteSchedule ? visit.scheduledEndAt : visit.endedAt;
  if (!start || !end) return 0;

  const grossMinutes =
    (new Date(end).getTime() - new Date(start).getTime()) / 60_000;
  if (!Number.isFinite(grossMinutes) || grossMinutes <= 0) return 0;

  const breakMinutes = toBreakRanges(breaks).reduce((total, interval) => {
    const duration = (interval.end - interval.start) / 60_000;
    return total + (Number.isFinite(duration) && duration > 0 ? duration : 0);
  }, 0);

  return Math.ceil(Math.max(0, grossMinutes - breakMinutes) / 15);
}

export interface StaffingIntervalSlice {
  ratio: StaffingRatio;
  provider: StaffingProvider;
  startedAt: Date | string;
  endedAt: Date | string | null;
}

/**
 * Split a visit into eXPRES export slices based on care-staffing intervals.
 * Each slice gets a code (NA / ZC / ZE) and unit count (15-minute increments).
 */
export function calculateServiceMinutesByCode(
  visit: {
    scheduledStartAt?: Date | string | null;
    scheduledEndAt?: Date | string | null;
    startedAt?: Date | string | null;
    endedAt?: Date | string | null;
  },
  breaks: Pick<VisitBreakInterval, 'startedAt' | 'endedAt'>[],
  intervals: StaffingIntervalSlice[],
): Record<string, number> {
  if (!intervals.length) {
    const units = calculateServiceUnits(visit, breaks);
    return units > 0 ? { NA: units * 15 } : {};
  }

  const hasCompleteSchedule =
    Boolean(visit.scheduledStartAt) && Boolean(visit.scheduledEndAt);
  const visitStartRaw = hasCompleteSchedule
    ? visit.scheduledStartAt
    : visit.startedAt;
  const visitEndRaw = hasCompleteSchedule
    ? visit.scheduledEndAt
    : visit.endedAt;
  if (!visitStartRaw || !visitEndRaw) return {};

  const visitStart = new Date(visitStartRaw).getTime();
  const visitEnd = new Date(visitEndRaw).getTime();
  if (visitStart >= visitEnd) return {};

  const breakRanges = toBreakRanges(breaks);
  const minutesByCode: Record<string, number> = {};

  for (const interval of intervals) {
    const ms = netIntervalMs(interval, visitStart, visitEnd, breakRanges);
    if (ms <= 0) continue;

    let code: string;
    if (interval.ratio === StaffingRatio.TWO_TO_ONE) {
      code = interval.provider === StaffingProvider.EXTERNAL ? 'ZE' : 'ZC';
    } else {
      code = 'NA';
    }

    minutesByCode[code] = (minutesByCode[code] ?? 0) + ms / 60_000;
  }

  return minutesByCode;
}

export function calculateServiceUnitsByInterval(
  visit: {
    scheduledStartAt?: Date | string | null;
    scheduledEndAt?: Date | string | null;
    startedAt?: Date | string | null;
    endedAt?: Date | string | null;
  },
  breaks: Pick<VisitBreakInterval, 'startedAt' | 'endedAt'>[],
  intervals: StaffingIntervalSlice[],
): Array<{ code: string; units: number }> {
  const minutesByCode = calculateServiceMinutesByCode(visit, breaks, intervals);

  return Object.entries(minutesByCode)
    .map(([code, minutes]) => ({
      code,
      units: Math.ceil(Math.max(0, minutes) / 15),
    }))
    .filter((s) => s.units > 0);
}

const CLASSIFICATION_DISPLAY_PRIORITY: Record<string, number> = {
  ZE: 3,
  ZC: 2,
  NA: 1,
};

export type AutoServiceClassificationCode = 'NA' | 'ZC' | 'ZE';

/**
 * Dominant NA / ZC / ZE code from care-staffing intervals (same rules as billing export).
 * Used for Default Classification display until an admin sets classification at approval.
 */
export function deriveDominantServiceClassification(
  visit: {
    scheduledStartAt?: Date | string | null;
    scheduledEndAt?: Date | string | null;
    startedAt?: Date | string | null;
    endedAt?: Date | string | null;
  },
  breaks: Pick<VisitBreakInterval, 'startedAt' | 'endedAt'>[],
  intervals: StaffingIntervalSlice[],
  options?: { endFallback?: Date | string },
): AutoServiceClassificationCode | null {
  if (!visit.startedAt && !visit.scheduledStartAt) {
    return null;
  }

  const visitForCalc = {
    ...visit,
    endedAt: visit.endedAt ?? options?.endFallback ?? null,
  };

  const minutesByCode = calculateServiceMinutesByCode(
    visitForCalc,
    breaks,
    intervals,
  );
  const entries = Object.entries(minutesByCode).filter(
    ([, minutes]) => minutes > 0,
  );
  if (!entries.length) {
    return null;
  }

  const ranked = entries.sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return (
      (CLASSIFICATION_DISPLAY_PRIORITY[b[0]] ?? 0) -
      (CLASSIFICATION_DISPLAY_PRIORITY[a[0]] ?? 0)
    );
  });

  const topCode = ranked[0]?.[0];
  if (topCode === 'NA' || topCode === 'ZC' || topCode === 'ZE') {
    return topCode;
  }

  return null;
}

export function calculateMileageUnits(
  mileageAmount: number | string | null | undefined,
): number {
  const amount = Number(mileageAmount);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

export interface eXPRESCsvExportRow {
  clientName: string;
  date: string;
  dspName: string;
  externalValue: string;
  internalValue: string;
  units: number;
  gpsIn?: string;
  gpsOut?: string;
  clockIn?: string;
  clockOut?: string;
}

const escapeCsvValue = (value: string | number) => escapeCsvCell(value);

const formatClock = (value?: string | Date | null) => {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toISOString();
};

export function resolveColumnValue(
  row: eXPRESCsvExportRow,
  column: eXPRESColumnLayoutItem,
): string | number {
  if (column.kind === 'expres') {
    return column.code && column.code === row.externalValue
      ? row.externalValue
      : '';
  }

  switch (column.field) {
    case 'client':
      return row.clientName;
    case 'date':
      return row.date;
    case 'dsp':
      return row.dspName;
    case 'externalValue':
      return row.externalValue;
    case 'internalValue':
      return row.internalValue;
    case 'units':
      return row.units;
    case 'gpsIn':
      return row.gpsIn ?? '';
    case 'gpsOut':
      return row.gpsOut ?? '';
    case 'clockIn':
      return formatClock(row.clockIn);
    case 'clockOut':
      return formatClock(row.clockOut);
    default:
      return '';
  }
}

type eXPRESCsvLayoutInput =
  | Record<string, string>
  | eXPRESColumnLayoutItem[]
  | {
      fieldMappings?: Record<string, string>;
      columnLayout?: eXPRESColumnLayoutItem[] | null;
    };

function isLayoutOptions(value: eXPRESCsvLayoutInput): value is {
  fieldMappings?: Record<string, string>;
  columnLayout?: eXPRESColumnLayoutItem[] | null;
} {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    ('fieldMappings' in value || 'columnLayout' in value)
  );
}

export function buildeXPRESCsv(
  rows: eXPRESCsvExportRow[],
  mappingsOrLayout: eXPRESCsvLayoutInput,
): string {
  const columnLayout = Array.isArray(mappingsOrLayout)
    ? synthesizeColumnLayout({}, mappingsOrLayout)
    : isLayoutOptions(mappingsOrLayout)
      ? synthesizeColumnLayout(
          mappingsOrLayout.fieldMappings ?? {},
          mappingsOrLayout.columnLayout,
        )
      : synthesizeColumnLayout(mappingsOrLayout);

  const header = columnLayout.map((column) => getColumnLabel(column));

  return [
    header.map(escapeCsvValue).join(','),
    ...rows.map((row) =>
      columnLayout
        .map((column) => resolveColumnValue(row, column))
        .map(escapeCsvValue)
        .join(','),
    ),
  ].join('\n');
}

/** Resolve which expres destination label a code fills, if any. */
export function getMappedDestinationLabel(
  externalValue: string,
  columnLayout: eXPRESColumnLayoutItem[],
): string {
  const match = columnLayout.find(
    (column) => column.kind === 'expres' && column.code === externalValue,
  );
  return match ? getColumnLabel(match) : '';
}
