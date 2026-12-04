import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateReportFolderDto {
  @IsString()
  @MaxLength(100)
  name: string;

  @IsOptional()
  sortOrder?: number;
}
