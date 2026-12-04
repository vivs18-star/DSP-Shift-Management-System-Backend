import { PartialType } from '@nestjs/mapped-types';
import { CreateUserContinuingEducationDto } from './create-user-continuing-education.dto';

export class UpdateUserContinuingEducationDto extends PartialType(
  CreateUserContinuingEducationDto,
) {}
