import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class CreateUserCertificationLicenseDto {
  @IsUUID()
  @IsNotEmpty()
  dspUserId: string;

  @IsDateString()
  @IsNotEmpty()
  submissionDate: string;

  @IsString()
  @IsNotEmpty()
  description: string;

  @IsUUID()
  @IsOptional()
  supportingFileId?: string;

  @IsDateString()
  @IsNotEmpty()
  expirationDate: string;
}
