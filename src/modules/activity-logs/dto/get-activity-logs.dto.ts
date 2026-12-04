import {
  IsOptional,
  IsString,
  IsInt,
  Min,
  IsEnum,
  IsIn,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  ACTIVITY_LOG_LIST_SORT_COLUMNS,
  LIST_SORT_ORDERS,
} from '@common/constants/list-sort.constants';
import {
  emptyToUndefined,
  normalizeListSortOrderInput,
} from '@common/dto/list-sort-query.helpers';

export class GetActivityLogsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number = 10;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  role?: string;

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
  @Transform(({ value }) => emptyToUndefined(value))
  @IsIn([...ACTIVITY_LOG_LIST_SORT_COLUMNS])
  sortColumn?: string = 'createdAt';

  @IsOptional()
  @Transform(({ value }) => normalizeListSortOrderInput(value))
  @IsIn([...LIST_SORT_ORDERS])
  sortOrder?: (typeof LIST_SORT_ORDERS)[number] = 'DESC';

  @IsOptional()
  @IsEnum(['all', 'high_level'])
  activityScope?: 'all' | 'high_level' = 'all';
}
