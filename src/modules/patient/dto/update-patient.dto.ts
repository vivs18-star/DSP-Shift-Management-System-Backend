import { MAX_PATIENT_SAFE_ZONES } from '@common/constants/geofence.constants';
import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { CHECKLIST_CHANGE_REASON_MAX_LENGTH } from '../client-checklist-change.util';
import { CreatePatientDto, PatientSafeZoneDto } from './create-patient.dto';

export class UpdatePatientDto extends PartialType(CreatePatientDto) {
  /** Explicitly declared so ValidationPipe whitelist picks them up reliably. */
  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Available miles cannot be negative' })
  availableMiles?: number;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Monthly miles allocation cannot be negative' })
  monthlyMilesAllocation?: number;

  /** Subset of `dspIds`: assigned DSPs who live with the client. */
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  livingWithDspIds?: string[];

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  responsiblePartyIds?: string[];

  @IsOptional()
  @IsBoolean()
  accessToSensitiveInformation?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PATIENT_SAFE_ZONES, {
    message: 'A client can have at most 5 safe zones',
  })
  @ValidateNested({ each: true })
  @Type(() => PatientSafeZoneDto)
  safeZones?: PatientSafeZoneDto[];

  /**
   * "Why was this change made?" — required (non-blank) when the save changes
   * the checklist (`carePlanLabels`) compared with the stored one. Stored in
   * the checklist change log and the audit log with the computed change list.
   */
  @IsOptional()
  @IsString()
  @MaxLength(CHECKLIST_CHANGE_REASON_MAX_LENGTH)
  changeReason?: string;

  /**
   * MED-BUG-10: the hours balance the form loaded. `availableHours` on a
   * profile save is applied only when this matches the current balance (409
   * otherwise); without it, `availableHours` is ignored and the balance is
   * changed through the add / remove / reset endpoints.
   */
  @IsOptional()
  @IsNumber()
  expectedAvailableHours?: number;
}
