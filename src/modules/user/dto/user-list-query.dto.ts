import { Transform, Type } from 'class-transformer';
import { IsArray, IsIn, IsOptional, IsString } from 'class-validator';

import {
  LIST_SORT_ORDERS,
  USER_LIST_SORT_COLUMNS,
} from '@common/constants/list-sort.constants';
import {
  emptyToUndefined,
  normalizeListSortOrderInput,
} from '@common/dto/list-sort-query.helpers';
import { CARE_WEEKDAYS } from '@modules/care-availability/care-availability.constants';
import { normalizeAvailableWeekdays } from '../user-dsp-list-filters';

/** Normalize columns[] / columns query keys from axios. */
function normalizeColumnsQuery(value: unknown): string[] | undefined {
  if (value == null || value === '') return undefined;
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === 'string');
  }
  if (typeof value === 'string') return [value];
  return undefined;
}

/** Query params for GET /user (list / options). */
export class UserListQueryDto {
  /** Axios sends `columns[]=`; whitelisted for global ValidationPipe forbidNonWhitelisted. */
  @IsOptional()
  @Transform(({ value }) => normalizeColumnsQuery(value))
  @IsArray()
  @IsString({ each: true })
  'columns[]'?: string[];

  @IsOptional()
  @Transform(({ value }) => normalizeColumnsQuery(value))
  @IsArray()
  @IsString({ each: true })
  columns?: string[];

  @IsOptional()
  @IsString()
  optionsOnly?: string;

  @IsOptional()
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  limit?: number;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(({ value }) => emptyToUndefined(value))
  @IsIn([...USER_LIST_SORT_COLUMNS])
  sortColumn?: string;

  @IsOptional()
  @Transform(({ value }) => normalizeListSortOrderInput(value))
  @IsIn([...LIST_SORT_ORDERS])
  sortOrder?: (typeof LIST_SORT_ORDERS)[number];

  @IsOptional()
  @IsString()
  all?: string;

  @IsOptional()
  @IsString()
  userType?: string;

  @IsOptional()
  @IsString()
  roleId?: string;

  @IsOptional()
  @IsString()
  roleIds?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  dspId?: string;

  @IsOptional()
  @IsString()
  excludeSelf?: string;

  @IsOptional()
  @IsString()
  caregiverId?: string;

  @IsOptional()
  @IsString()
  includeFormSubmissions?: string;

  @IsOptional()
  @IsString()
  county?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsIn(['MALE', 'FEMALE', 'OTHER'])
  gender?: string;

  @IsOptional()
  @Type(() => Number)
  ageMin?: number;

  @IsOptional()
  @Type(() => Number)
  ageMax?: number;

  @IsOptional()
  @IsIn([...CARE_WEEKDAYS])
  availableWeekday?: string;

  /** Axios sends `availableWeekdays[]=`; whitelisted for global ValidationPipe. */
  @IsOptional()
  @Transform(
    ({ value, obj }: { value: unknown; obj: Record<string, unknown> }) =>
      normalizeAvailableWeekdays(
        value ?? obj['availableWeekdays[]'] ?? obj.availableWeekdays,
      ),
  )
  @IsArray()
  @IsIn([...CARE_WEEKDAYS], { each: true })
  availableWeekdays?: string[];

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    normalizeAvailableWeekdays(value),
  )
  @IsArray()
  @IsIn([...CARE_WEEKDAYS], { each: true })
  'availableWeekdays[]'?: string[];
}
