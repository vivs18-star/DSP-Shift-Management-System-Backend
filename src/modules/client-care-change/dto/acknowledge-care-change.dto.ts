import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class AcknowledgeCareChangeDto {
  @ApiPropertyOptional({ description: 'Visit context when acknowledging' })
  @IsOptional()
  @IsUUID()
  visitId?: string;
}
