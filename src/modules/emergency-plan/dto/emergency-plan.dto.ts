import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  EmergencyPlanScope,
  EmergencyPlanSourceType,
  EmergencyPlanStatus,
} from '../entities/emergency-plan.entity';

export class CreateEmergencyPlanDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name: string;

  @IsEnum(EmergencyPlanScope)
  scope: EmergencyPlanScope;

  @ValidateIf(
    (dto: CreateEmergencyPlanDto) => dto.scope === EmergencyPlanScope.CLIENTS,
  )
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  clientIds?: string[];

  @IsEnum(EmergencyPlanSourceType)
  sourceType: EmergencyPlanSourceType;

  /**
   * When set, the new plan replaces this APPROVED plan: the old one becomes
   * SUPERSEDED and is never served as current again.
   */
  @IsOptional()
  @IsUUID()
  supersedesPlanId?: string;

  @ValidateIf(
    (dto: CreateEmergencyPlanDto) =>
      dto.sourceType === EmergencyPlanSourceType.FORM,
  )
  @IsUUID()
  formSubmissionId?: string;

  @ValidateIf(
    (dto: CreateEmergencyPlanDto) =>
      dto.sourceType === EmergencyPlanSourceType.FORM,
  )
  @IsOptional()
  @IsUUID()
  templateId?: string;

  @ValidateIf(
    (dto: CreateEmergencyPlanDto) =>
      dto.sourceType === EmergencyPlanSourceType.DOCUMENT,
  )
  @IsUUID()
  fileId?: string;
}

export class UpdateEmergencyPlanDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsEnum(EmergencyPlanScope)
  scope?: EmergencyPlanScope;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  clientIds?: string[];

  /** APPROVED or WITHDRAWN (SUPERSEDED is set only by creating a replacement). */
  @IsOptional()
  @IsEnum(EmergencyPlanStatus)
  status?: EmergencyPlanStatus;
}

export class ListEmergencyPlansQueryDto {
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @IsEnum(EmergencyPlanStatus)
  status?: EmergencyPlanStatus;
}
