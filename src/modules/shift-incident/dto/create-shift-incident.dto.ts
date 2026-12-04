import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
} from 'class-validator';

export class CreateShiftIncidentDto {
  @IsUUID()
  visitId: string;

  /** Autofilled client-side to "now"; accepted as an override for offline sync. */
  @IsOptional()
  @IsDateString()
  occurredAt?: string;

  /** Autofilled client-side when the modal opens; used to detect manual time edits. */
  @IsOptional()
  @IsDateString()
  defaultOccurredAt?: string;

  /** Autofilled client-side from the shift/client address; server falls back if omitted. */
  @IsOptional()
  @IsString()
  location?: string;

  /** Original location when modal opened; used to detect location changes. */
  @IsOptional()
  @IsString()
  originalLocation?: string;

  @IsString()
  @MinLength(1)
  details: string;

  @ApiPropertyOptional({
    description:
      'Device-generated UUID for a report queued offline. Re-sending the same id returns the original report instead of creating a duplicate.',
  })
  @IsOptional()
  @IsUUID()
  clientRequestId?: string;

  @ApiPropertyOptional({
    description:
      'When the device captured the report. Used as the incident time when occurredAt is omitted.',
  })
  @IsOptional()
  @IsDateString()
  clientCapturedAt?: string;
}
