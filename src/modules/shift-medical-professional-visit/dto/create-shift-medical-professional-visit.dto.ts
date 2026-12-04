import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { MedicalProfessionalType } from '../entities/shift-medical-professional-visit.entity';

export class CreateShiftMedicalProfessionalVisitDto {
  @IsUUID()
  id: string;

  @IsUUID()
  visitId: string;

  @IsEnum(MedicalProfessionalType)
  professionalType: MedicalProfessionalType;

  @ValidateIf(
    (dto: CreateShiftMedicalProfessionalVisitDto) =>
      dto.professionalType === MedicalProfessionalType.OTHER,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  otherProfessionalType?: string;

  @IsDateString()
  visitedAt: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  reason: string;

  @IsOptional()
  @IsDateString()
  clientUpdatedAt?: string;
}
