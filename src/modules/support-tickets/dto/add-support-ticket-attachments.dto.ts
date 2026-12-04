import { IsOptional, IsUUID } from 'class-validator';

/**
 * Optional link targets when uploading via multipart form fields.
 * Ticket-level uploads omit both; conversation/internal composers set one.
 */
export class AddSupportTicketAttachmentsDto {
  @IsOptional()
  @IsUUID('4')
  messageId?: string;

  @IsOptional()
  @IsUUID('4')
  internalNoteId?: string;
}
