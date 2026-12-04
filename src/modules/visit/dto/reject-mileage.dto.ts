import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class RejectMileageDto {
  @ApiProperty({ description: 'Reason for rejecting the mileage claim' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  rejectionReason: string;
}
