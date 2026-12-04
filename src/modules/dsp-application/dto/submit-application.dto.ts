import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  ABOUT_ME_MAX,
  CARE_WEEKDAYS,
  EXPLANATION_MAX,
} from '@modules/care-availability/care-availability.constants';
import type { CareWeekday } from '@modules/care-availability/care-availability.constants';

export class ApplicationSelectionDto {
  @IsUUID()
  systemConfigId: string;

  @IsOptional()
  @IsIn(CARE_WEEKDAYS)
  weekday?: CareWeekday;

  @IsOptional()
  @IsString()
  @MaxLength(EXPLANATION_MAX)
  explanation?: string;
}

export class SubmitApplicationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\+?\d[\d\s\-()]{7,19}$/, {
    message: 'Phone number must be a valid format',
  })
  phone: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  addressLine1?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  zip?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  county?: string;

  @IsBoolean()
  emergencyShiftCoverage: boolean;

  @IsBoolean()
  ableToTransport: boolean;

  @IsBoolean()
  hasOwnVehicle: boolean;

  @IsBoolean()
  medicationManagement: boolean;

  @IsBoolean()
  medicalEquipment: boolean;

  @IsBoolean()
  pbspSupport: boolean;

  @IsBoolean()
  oisCertification: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(ABOUT_ME_MAX)
  aboutMe?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  otherNurseSkills?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  otherUnwillingTasks?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  signatureName: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ApplicationSelectionDto)
  selections: ApplicationSelectionDto[];

  /** Honeypot — must be empty. Named to look like a real field. */
  @IsOptional()
  @IsString()
  website?: string;
}
