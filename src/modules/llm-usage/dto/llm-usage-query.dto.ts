import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export const LLM_USAGE_STATUSES = ['success', 'failure', 'timeout'] as const;

const ToStringArray = ({ value }: { value: unknown }): string[] =>
  value == null
    ? []
    : Array.isArray(value)
      ? (value as string[])
      : [value as string];

export class LlmUsageQueryDto {
  @ApiPropertyOptional({
    description:
      'Range start (UTC), YYYY-MM-DD or ISO timestamp. Range is at most 92 days.',
    example: '2026-10-01',
  })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({
    description:
      'Range end (UTC, inclusive calendar day). Must not be in the future.',
    example: '2026-10-31',
  })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({
    description:
      'Organization to report on. Defaults to the caller organization.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4')
  orgId?: string;

  @ApiPropertyOptional({
    description: 'Feature areas (e.g. "Help chat", "Shift AI", "Other")',
    type: [String],
  })
  @IsOptional()
  @Transform(ToStringArray)
  @IsArray()
  @IsString({ each: true })
  featureArea?: string[];

  @ApiPropertyOptional({ description: 'Feature keys', type: [String] })
  @IsOptional()
  @Transform(ToStringArray)
  @IsArray()
  @IsString({ each: true })
  feature?: string[];

  @ApiPropertyOptional({ description: 'Model ids', type: [String] })
  @IsOptional()
  @Transform(ToStringArray)
  @IsArray()
  @IsString({ each: true })
  model?: string[];

  @ApiPropertyOptional({
    description: 'Request statuses',
    enum: LLM_USAGE_STATUSES,
    isArray: true,
  })
  @IsOptional()
  @Transform(ToStringArray)
  @IsArray()
  @IsIn([...LLM_USAGE_STATUSES], { each: true })
  status?: string[];

  @ApiPropertyOptional({
    description: 'Caller user ids',
    type: [String],
    format: 'uuid',
  })
  @IsOptional()
  @Transform(ToStringArray)
  @IsArray()
  @IsUUID('4', { each: true })
  userId?: string[];
}

export class LlmUsageRecordsQueryDto extends LlmUsageQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}
