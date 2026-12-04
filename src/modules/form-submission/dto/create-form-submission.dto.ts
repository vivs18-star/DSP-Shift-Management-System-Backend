import { Transform, Type } from 'class-transformer';
import { IsEnum, IsObject, IsOptional, IsUUID } from 'class-validator';
import { FormEntityScope } from '@modules/form-template/entities/form-template.entity';
import { FormSubmissionStatus } from '@modules/form-submission/entities/form-submission.entity';
import type { FormSubmissionData } from '@modules/form-template/form-template.types';

export class CreateFormSubmissionDto {
  @IsUUID()
  templateId: string;

  @IsOptional()
  @IsUUID()
  templateVersionId?: string;

  @IsOptional()
  @IsEnum(FormEntityScope)
  entityType?: FormEntityScope;

  @IsOptional()
  @IsUUID()
  entityId?: string;

  @IsObject()
  @Type(() => Object)
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value === 'string') {
      return JSON.parse(value) as FormSubmissionData;
    }
    return value as FormSubmissionData;
  })
  data: FormSubmissionData;

  @IsOptional()
  @IsEnum(FormSubmissionStatus)
  status?: FormSubmissionStatus;
}
