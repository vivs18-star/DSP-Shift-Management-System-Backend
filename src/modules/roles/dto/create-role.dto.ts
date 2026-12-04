import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsOptional,
  IsEnum,
} from 'class-validator';
import { RoleCategory } from '@common/constants';

export class CreateRoleDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  name: string;

  @IsOptional()
  @IsEnum([RoleCategory.EMPLOYEE, RoleCategory.NON_EMPLOYEE], {
    message: 'category must be EMPLOYEE or NON_EMPLOYEE',
  })
  category?: RoleCategory.EMPLOYEE | RoleCategory.NON_EMPLOYEE;
}
