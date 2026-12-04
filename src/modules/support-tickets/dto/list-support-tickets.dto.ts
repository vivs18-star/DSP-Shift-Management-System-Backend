import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import {
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketRoutedTeam,
  SupportTicketSource,
  SupportTicketStatus,
} from '../constants/support-ticket.constants';

export class ListSupportTicketsDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(SupportTicketStatus)
  status?: SupportTicketStatus;

  @IsOptional()
  @IsEnum(SupportTicketPriority)
  priority?: SupportTicketPriority;

  @IsOptional()
  @IsEnum(SupportTicketCategory)
  issueCategory?: SupportTicketCategory;

  @IsOptional()
  @IsEnum(SupportTicketRoutedTeam)
  routedTeam?: SupportTicketRoutedTeam;

  @IsOptional()
  @IsEnum(SupportTicketSource)
  source?: SupportTicketSource;

  /** UUID of assignee, or the literal `unassigned` for tickets with no assignee. */
  @IsOptional()
  @IsString()
  assignedToUserId?: string;

  @IsOptional()
  @IsUUID()
  requesterUserId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsOptional()
  @IsString()
  sortBy?: 'createdAt' | 'updatedAt' | 'priority' | 'status' | 'ticketNumber' =
    'createdAt';

  @IsOptional()
  @IsString()
  sortOrder?: 'ASC' | 'DESC' = 'DESC';
}
