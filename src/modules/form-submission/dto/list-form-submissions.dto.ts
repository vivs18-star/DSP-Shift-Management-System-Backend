import { IsEnum, IsOptional, IsUUID, IsNumberString } from 'class-validator';
import { Transform } from 'class-transformer';
import { FormEntityScope } from '@modules/form-template/entities/form-template.entity';
import { FormSubmissionStatus } from '@modules/form-submission/entities/form-submission.entity';

export class ListFormSubmissionsDto {
  @IsOptional()
  @IsNumberString()
  page?: string;

  @IsOptional()
  @IsNumberString()
  limit?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  all?: boolean;

  @IsOptional()
  @IsUUID()
  templateId?: string;

  @IsOptional()
  @IsEnum(FormEntityScope)
  entityType?: FormEntityScope;

  @IsOptional()
  @IsUUID()
  entityId?: string;

  @IsOptional()
  @IsEnum(FormSubmissionStatus)
  status?: FormSubmissionStatus;
}
