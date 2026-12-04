import {
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateUserContinuingEducationDto {
  @IsUUID()
  @IsNotEmpty()
  dspUserId: string;

  @IsDateString()
  @IsNotEmpty()
  submissionDate: string;

  @IsString()
  @IsNotEmpty()
  description: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  hours: number;

  @IsUUID()
  @IsOptional()
  supportingFileId?: string;

  @IsDateString()
  @IsNotEmpty()
  expirationDate: string;
}
