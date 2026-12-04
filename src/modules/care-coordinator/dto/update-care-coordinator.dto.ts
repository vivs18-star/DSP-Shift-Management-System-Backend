import { PartialType } from '@nestjs/mapped-types';
import { CreateCareCoordinatorDto } from './create-care-coordinator.dto';

export class UpdateCareCoordinatorDto extends PartialType(
  CreateCareCoordinatorDto,
) {}
