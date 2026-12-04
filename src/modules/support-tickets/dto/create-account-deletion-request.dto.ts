import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ACCOUNT_DELETION_REASON_MAX_LENGTH } from '../constants/account-deletion.constants';

export class CreateAccountDeletionRequestDto {
  @ApiPropertyOptional({
    description: 'Optional reason the user gives for leaving.',
    maxLength: ACCOUNT_DELETION_REASON_MAX_LENGTH,
  })
  @IsOptional()
  @IsString()
  @MaxLength(ACCOUNT_DELETION_REASON_MAX_LENGTH)
  reason?: string;
}
