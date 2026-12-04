import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateShiftBehaviorReportDto {
  @ApiProperty({ description: 'Visit/shift ID' })
  @IsUUID()
  visitId: string;

  @ApiProperty({ description: 'Brief description of the behavior observed' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  description: string;
}
