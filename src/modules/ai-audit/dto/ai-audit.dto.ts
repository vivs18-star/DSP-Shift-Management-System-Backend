import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import {
  AiAuditCategory,
  AiAuditPeriodType,
  AiAuditRunStatus,
} from '../ai-audit.constants';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export class TriggerAiAuditDto {
  @ApiProperty({ enum: AiAuditPeriodType })
  @IsEnum(AiAuditPeriodType)
  periodType: AiAuditPeriodType;

  @ApiPropertyOptional({
    description:
      'Any date (YYYY-MM-DD) inside the period to audit. Defaults to the last completed period.',
  })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'periodDate must be YYYY-MM-DD' })
  periodDate?: string;

  @ApiPropertyOptional({
    description: 'Re-run the audit even if this period was already audited.',
  })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  force?: boolean;
}

export class ListAiAuditRunsDto {
  @IsOptional()
  @IsEnum(AiAuditPeriodType)
  periodType?: AiAuditPeriodType;

  @IsOptional()
  @IsEnum(AiAuditRunStatus)
  status?: AiAuditRunStatus;

  @ApiPropertyOptional({ description: 'Period start on or after (YYYY-MM-DD)' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ description: 'Period start before (YYYY-MM-DD)' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}

export class AiAuditTrendQueryDto {
  @IsOptional()
  @IsEnum(AiAuditPeriodType)
  periodType?: AiAuditPeriodType = AiAuditPeriodType.WEEKLY;

  @IsOptional()
  @IsEnum(AiAuditCategory)
  category?: AiAuditCategory;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(52)
  limit?: number = 12;
}
