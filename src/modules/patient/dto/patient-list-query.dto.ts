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
  PATIENT_LIST_SORT_COLUMNS,
} from '@common/constants/list-sort.constants';
import {
  emptyToUndefined,
  normalizeListSortOrderInput,
} from '@common/dto/list-sort-query.helpers';

function normalizeColumnsQuery(value: unknown): string[] | undefined {
  if (value == null || value === '') return undefined;
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === 'string');
  }
  if (typeof value === 'string') return [value];
  return undefined;
}

/** Query params for GET /patient list. */
export class PatientListQueryDto {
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
  @IsIn([...PATIENT_LIST_SORT_COLUMNS])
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
  removeAssigned?: string;

  @IsOptional()
  @IsString()
  dspId?: string;

  @IsOptional()
  @IsString()
  caregiverId?: string;
}
