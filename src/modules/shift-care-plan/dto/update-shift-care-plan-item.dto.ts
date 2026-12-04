import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class UpdateShiftCarePlanItemDto {
  @ApiPropertyOptional({
    description:
      'Item status (PENDING, COMPLETED, SKIPPED or a custom key). Optional when `checked` is sent.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(16)
  @Matches(/^[A-Z][A-Z0-9_]{0,15}$/)
  status?: string;

  @ApiPropertyOptional({
    description:
      'Checkbox state. true maps to COMPLETED, false to PENDING (skipped at clock-out). Ignored when `status` is sent.',
  })
  @IsOptional()
  @IsBoolean()
  checked?: boolean;

  @IsOptional()
  @IsString()
  comment?: string;

  @IsOptional()
  @IsDateString()
  completedAt?: string;

  @IsDateString()
  clientUpdatedAt: string;

  @IsOptional()
  @IsObject()
  aiFlags?: Record<string, unknown> | null;
}
