import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import {
  LIST_SORT_ORDERS,
  VISIT_LIST_SORT_COLUMNS,
} from '@common/constants/list-sort.constants';
import {
  emptyToUndefined,
  normalizeListSortOrderInput,
} from '@common/dto/list-sort-query.helpers';

/** One `key=value` stays a string; repeated `key[]=` arrives as an array. */
function normalizeQueryStringList(value: unknown): string[] | undefined {
  if (value == null || value === '') return undefined;
  if (Array.isArray(value)) {
    const items = value.filter((v): v is string => typeof v === 'string');
    return items.length ? items : undefined;
  }
  if (typeof value === 'string') return [value];
  return undefined;
}

/** Query params for GET /visit (admin/coordinator list path). */
export class VisitListQueryDto {
  @IsOptional()
  @Transform(({ value }) => normalizeQueryStringList(value))
  @IsArray()
  @IsString({ each: true })
  'columns[]'?: string[];

  @IsOptional()
  @Transform(({ value }) => normalizeQueryStringList(value))
  @IsArray()
  @IsString({ each: true })
  columns?: string[];

  /**
   * Shifts Management always sends these. The controller reads them with
   * `@Query('…[]')`; they still have to be declared here or
   * `forbidNonWhitelisted` rejects the request
   * (`property status[] should not exist`).
   */
  @IsOptional()
  @Transform(({ value }) => normalizeQueryStringList(value))
  @IsArray()
  @IsString({ each: true })
  'status[]'?: string[];

  @IsOptional()
  @Transform(({ value }) => normalizeQueryStringList(value))
  @IsArray()
  @IsString({ each: true })
  'dspId[]'?: string[];

  @IsOptional()
  @Transform(({ value }) => normalizeQueryStringList(value))
  @IsArray()
  @IsString({ each: true })
  'clientId[]'?: string[];

  /** Ticket modal and caregiver visit filters send the unbracketed keys. */
  @IsOptional()
  @Transform(({ value }) => normalizeQueryStringList(value))
  @IsArray()
  @IsString({ each: true })
  dspId?: string[];

  @IsOptional()
  @Transform(({ value }) => normalizeQueryStringList(value))
  @IsArray()
  @IsString({ each: true })
  clientId?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(({ value }) => emptyToUndefined(value))
  @IsIn([...VISIT_LIST_SORT_COLUMNS])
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
  optionsOnly?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @IsString()
  classification?: string;

  /** Axios may send one code or `classification[]` repeated. */
  @IsOptional()
  @Transform(({ value }) => normalizeQueryStringList(value))
  @IsArray()
  @IsString({ each: true })
  'classification[]'?: string[];

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  includeFormSubmissions?: boolean | string;
}
