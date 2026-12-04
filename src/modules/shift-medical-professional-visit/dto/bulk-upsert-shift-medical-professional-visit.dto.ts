import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { CreateShiftMedicalProfessionalVisitDto } from './create-shift-medical-professional-visit.dto';

export class BulkUpsertShiftMedicalProfessionalVisitDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateShiftMedicalProfessionalVisitDto)
  items: CreateShiftMedicalProfessionalVisitDto[];
}
