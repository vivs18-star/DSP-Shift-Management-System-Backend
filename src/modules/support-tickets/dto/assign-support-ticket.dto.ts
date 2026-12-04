import { IsOptional, IsUUID, ValidateIf } from 'class-validator';

export class AssignSupportTicketDto {
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  assignedToUserId?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  assignedToGroupId?: string | null;
}
