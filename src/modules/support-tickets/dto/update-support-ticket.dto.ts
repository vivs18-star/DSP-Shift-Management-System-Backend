import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  SupportTicketCategory,
  SUPPORT_TICKET_CONCLUSION_MAX_LENGTH,
  SupportTicketPriority,
  SupportTicketStatus,
} from '../constants/support-ticket.constants';

export class UpdateSupportTicketDto {
  @IsOptional()
  @IsEnum(SupportTicketStatus)
  status?: SupportTicketStatus;

  @IsOptional()
  @IsEnum(SupportTicketPriority)
  priority?: SupportTicketPriority;

  @IsOptional()
  @IsEnum(SupportTicketCategory)
  issueCategory?: SupportTicketCategory;

  /** Required by the service when status becomes RESOLVED or CLOSED. */
  @IsOptional()
  @IsString()
  @MaxLength(SUPPORT_TICKET_CONCLUSION_MAX_LENGTH)
  conclusion?: string;
}
