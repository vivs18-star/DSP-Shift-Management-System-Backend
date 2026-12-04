import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { eXPRESServiceClassification } from '../entities/visit.entity';

export class ApproveVisitDto {
  @ApiPropertyOptional({ enum: eXPRESServiceClassification })
  @IsOptional()
  @IsEnum(eXPRESServiceClassification)
  classification?: eXPRESServiceClassification;
}
