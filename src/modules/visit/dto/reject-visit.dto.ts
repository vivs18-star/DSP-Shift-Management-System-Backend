import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class RejectVisitDto {
  @ApiProperty({ description: 'Reason for rejecting the shift for billing' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  reason: string;
}
