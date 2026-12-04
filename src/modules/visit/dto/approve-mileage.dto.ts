import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { eXPRESMileageClassification } from '../entities/visit.entity';

export class ApproveMileageDto {
  @ApiProperty({ enum: eXPRESMileageClassification })
  @IsEnum(eXPRESMileageClassification)
  classification: eXPRESMileageClassification;
}
