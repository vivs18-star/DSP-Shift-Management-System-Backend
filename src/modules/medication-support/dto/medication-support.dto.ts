import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { MedicationSignerRole } from '../entities/medication-log-entry.entity';

export class SetMedicationSupportEnabledDto {
  @IsBoolean()
  enabled: boolean;
}

export class CreateMedSupportSessionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  password: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  name: string;

  @IsEnum(MedicationSignerRole)
  role: MedicationSignerRole;
}

export class CreateMedicationLogEntryDto {
  @IsOptional()
  @IsBoolean()
  signOffOnly?: boolean;

  @ValidateIf((dto: CreateMedicationLogEntryDto) => !dto.signOffOnly)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  medicationGiven?: string;

  @ValidateIf((dto: CreateMedicationLogEntryDto) => !dto.signOffOnly)
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  dosageGiven?: string;

  /**
   * Required for medication entries. Optional for sign-without-medication:
   * when omitted the server records the signing time (`HH:mm`).
   */
  @ValidateIf(
    (dto: CreateMedicationLogEntryDto) =>
      !dto.signOffOnly ||
      (dto.timeGiven !== undefined &&
        dto.timeGiven !== null &&
        dto.timeGiven !== ''),
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  timeGiven?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  byName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(400000)
  signature: string;
}

export class VoidMedicationLogEntryDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class MedicationLogDateQueryDto {
  /** Log day as `YYYY-MM-DD`; defaults to today. */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date?: string;
}
