import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  ABOUT_ME_MAX,
  CARE_WEEKDAYS,
  EXPLANATION_MAX,
} from '../care-availability.constants';
import type { CareWeekday } from '../care-availability.constants';

export class CareSelectionDto {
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

export class UpsertCareAvailabilityDto {
  @IsBoolean()
  acceptingNewClients: boolean;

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

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CareSelectionDto)
  selections: CareSelectionDto[];
}
