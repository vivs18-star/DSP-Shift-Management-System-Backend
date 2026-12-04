import { Transform, Type } from 'class-transformer';
import { IsEnum, IsObject, IsOptional } from 'class-validator';
import { FormSubmissionStatus } from '@modules/form-submission/entities/form-submission.entity';
import type { FormSubmissionData } from '@modules/form-template/form-template.types';

export class UpdateFormSubmissionDto {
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
