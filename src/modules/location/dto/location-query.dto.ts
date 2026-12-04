import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { parseInt as parseQueryInt } from '@common/utils';

export class CountryListQueryDto {}

export class StateListQueryDto {
  @IsUUID()
  countryId: string;
}

export class CountyListQueryDto {
  /** State id; required unless `stateCode` is given. */
  @ValidateIf((o: CountyListQueryDto) => !o.stateCode)
  @IsUUID()
  stateId?: string;

  /** State postal code, e.g. `OR` (County View map/list). */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @MaxLength(10)
  stateCode?: string;
}

export class CityListQueryDto {
  @IsUUID()
  stateId: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  /** Comma-separated city names to include (e.g. existing blackout selections). */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  includeNames?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

export function resolveCityListLimit(raw: number | undefined): number {
  const parsed = parseQueryInt(raw);
  if (parsed === undefined) return 50;
  return Math.min(Math.max(parsed, 1), 200);
}

export function resolveCityListOffset(raw: number | undefined): number {
  const parsed = parseQueryInt(raw);
  if (parsed === undefined) return 0;
  return Math.max(parsed, 0);
}

export class InferStateQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  counties?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  cities?: string;
}
