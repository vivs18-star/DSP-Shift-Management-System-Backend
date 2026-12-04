import { IsEnum, IsNumberString, IsOptional, IsString } from 'class-validator';
import {
  FormTemplateStatus,
  FormTemplateType,
} from '@modules/form-template/entities/form-template.entity';

export class ListFormTemplatesDto {
  @IsOptional()
  @IsNumberString()
  page?: string;

  @IsOptional()
  @IsNumberString()
  limit?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  userRole?: string;

  @IsOptional()
  @IsString()
  folderId?: string;

  @IsOptional()
  @IsEnum(FormTemplateStatus)
  status?: FormTemplateStatus;

  @IsOptional()
  @IsEnum(FormTemplateType)
  templateType?: FormTemplateType;
}
