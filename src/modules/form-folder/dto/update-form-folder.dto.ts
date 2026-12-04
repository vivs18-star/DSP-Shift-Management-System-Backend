import {
  IsString,
  IsOptional,
  IsArray,
  IsUUID,
  IsInt,
  MaxLength,
} from 'class-validator';

export class UpdateFormFolderDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  roleIds?: string[];

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}
