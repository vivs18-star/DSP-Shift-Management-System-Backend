import { IsOptional, IsString, MaxLength } from 'class-validator';

export class UploadCareCoordinatorFilesBodyDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  documentType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  tags?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;
}
