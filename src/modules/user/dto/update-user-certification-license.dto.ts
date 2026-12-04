import { PartialType } from '@nestjs/mapped-types';
import { CreateUserCertificationLicenseDto } from './create-user-certification-license.dto';

export class UpdateUserCertificationLicenseDto extends PartialType(
  CreateUserCertificationLicenseDto,
) {}
