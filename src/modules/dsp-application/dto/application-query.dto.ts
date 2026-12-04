import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { Transform } from 'class-transformer';
import type { CareWeekday } from '@modules/care-availability/care-availability.constants';

function optionalBoolean({ value }: { value: unknown }): boolean | undefined {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return undefined;
}

function optionalPage(fallback: number) {
  return ({ value }: { value: unknown }): number => {
    const raw =
      typeof value === 'string' || typeof value === 'number' ? value : '';
    const parsed = Number.parseInt(String(raw), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };
}

export class ApplicationQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(['NEW', 'CONVERTED', 'ARCHIVED'])
  status?: string;

  /** Filter by employment type systemConfigId */
  @IsOptional()
  @IsUUID()
  employmentTypeId?: string;

  @IsOptional()
  @Transform(optionalBoolean)
  emergencyShiftCoverage?: boolean;

  @IsOptional()
  @Transform(optionalBoolean)
  ableToTransport?: boolean;

  @IsOptional()
  @Transform(optionalBoolean)
  hasOwnVehicle?: boolean;

  @IsOptional()
  @IsUUID()
  milesId?: string;

  @IsOptional()
  @IsString()
  weekday?: CareWeekday;

  @IsOptional()
  @IsUUID()
  timeRangeId?: string;

  @IsOptional()
  @IsUUID()
  nurseSkillId?: string;

  @IsOptional()
  @Transform(optionalBoolean)
  medicationManagement?: boolean;

  @IsOptional()
  @Transform(optionalBoolean)
  medicalEquipment?: boolean;

  @IsOptional()
  @Transform(optionalBoolean)
  pbspSupport?: boolean;

  @IsOptional()
  @Transform(optionalBoolean)
  oisCertification?: boolean;

  @IsOptional()
  @IsUUID()
  oisLevelId?: string;

  @IsOptional()
  @IsUUID()
  languageId?: string;

  @IsOptional()
  @IsString()
  county?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @Transform(optionalPage(1))
  page?: number;

  @IsOptional()
  @Transform(optionalPage(20))
  limit?: number;
}
