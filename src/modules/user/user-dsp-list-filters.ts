import { Brackets, SelectQueryBuilder } from 'typeorm';

import { CARE_WEEKDAYS } from '@modules/care-availability/care-availability.constants';
import type { CommonPaginationOptionType } from '@common/types';
import { User } from './entities/user.entity';

/** TypeORM alias for users — must be quoted in raw SQL (`user` is reserved in PostgreSQL). */
const USER_ALIAS = '"user"';

/** Normalize county labels for comparison ("Multnomah County" -> "multnomah"). */
export function normalizeCountyName(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+county$/i, '')
    .replace(/\s+/g, ' ');
}

const WEEKDAY_SET = new Set<string>(CARE_WEEKDAYS);

export function normalizeAvailableWeekdays(input: unknown): string[] {
  const raw: unknown[] = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(',')
      : input != null
        ? [input]
        : [];

  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const day = item.trim().toUpperCase();
    if (day && WEEKDAY_SET.has(day) && !out.includes(day)) {
      out.push(day);
    }
  }
  return out;
}

export type DspListFilterParams = Pick<
  CommonPaginationOptionType,
  | 'county'
  | 'gender'
  | 'ageMin'
  | 'ageMax'
  | 'availableWeekday'
  | 'availableWeekdays'
> & {
  /** Org scope for care availability profile rows (Update Care Availability). */
  orgId?: string;
  /** Axios / Express query key for weekday arrays. */
  'availableWeekdays[]'?: string | string[];
};

/** Read weekdays from any supported query shape (axios `availableWeekdays[]`, CSV, legacy single). */
export function resolveAvailableWeekdaysFromParams(
  params: DspListFilterParams,
): string[] {
  return normalizeAvailableWeekdays(
    params.availableWeekdays ??
      params['availableWeekdays[]'] ??
      params.availableWeekday,
  );
}

export function applyUserDspListFilters(
  queryBuilder: SelectQueryBuilder<User>,
  params: DspListFilterParams,
): void {
  const county = params.county?.trim();
  if (county) {
    const countyNorm = normalizeCountyName(county);
    queryBuilder.andWhere(
      new Brackets((qb) => {
        qb.where(
          `EXISTS (
            SELECT 1
            FROM jsonb_array_elements(COALESCE(${USER_ALIAS}.state_counties, '[]'::jsonb)) AS state_entry
            CROSS JOIN LATERAL jsonb_array_elements_text(
              COALESCE(state_entry->'counties', '[]'::jsonb)
            ) AS county_name(value)
            WHERE regexp_replace(lower(trim(county_name.value)), '\\s+county$', '') = :countyNorm
          )`,
          { countyNorm },
        ).orWhere(
          `EXISTS (
            SELECT 1
            FROM unnest(string_to_array(COALESCE(${USER_ALIAS}.county, ''), ',')) AS legacy_part(part)
            WHERE regexp_replace(lower(trim(legacy_part.part)), '\\s+county$', '') = :countyNorm
          )`,
          { countyNorm },
        );
      }),
    );
  }

  const gender = params.gender?.trim().toUpperCase();
  if (gender) {
    queryBuilder.andWhere('UPPER(user.gender) = :gender', { gender });
  }

  const ageMin = params.ageMin != null ? Number(params.ageMin) : NaN;
  const ageMax = params.ageMax != null ? Number(params.ageMax) : NaN;
  if (Number.isFinite(ageMin)) {
    queryBuilder.andWhere('user.date_of_birth IS NOT NULL');
    queryBuilder.andWhere(
      `DATE_PART('year', AGE(CURRENT_DATE, user.date_of_birth)) >= :ageMin`,
      { ageMin },
    );
  }
  if (Number.isFinite(ageMax)) {
    queryBuilder.andWhere('user.date_of_birth IS NOT NULL');
    queryBuilder.andWhere(
      `DATE_PART('year', AGE(CURRENT_DATE, user.date_of_birth)) <= :ageMax`,
      { ageMax },
    );
  }

  const weekdays = resolveAvailableWeekdaysFromParams(params);
  if (weekdays.length > 0) {
    const orgId = params.orgId?.trim();
    queryBuilder.andWhere(
      `EXISTS (
        SELECT 1
        FROM dsp_care_profiles cp
        INNER JOIN dsp_care_selections cs ON cs.profile_id = cp.id
        INNER JOIN system_configs sc ON sc.id = cs.system_config_id
        WHERE cp.user_id = ${USER_ALIAS}.id
          ${orgId ? 'AND cp.org_id = :careAvailabilityOrgId' : ''}
          AND cs.weekday IN (:...availableWeekdays)
          AND sc.category = 'CARE_TIME_RANGE'
          AND sc.deleted_at IS NULL
      )`,
      {
        availableWeekdays: weekdays,
        ...(orgId ? { careAvailabilityOrgId: orgId } : {}),
      },
    );
  }
}
