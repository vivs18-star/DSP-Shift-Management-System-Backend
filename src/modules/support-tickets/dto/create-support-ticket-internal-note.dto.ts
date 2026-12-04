import { IsString } from 'class-validator';

/** Body may be empty when the note is attachment-only. */
export class CreateSupportTicketInternalNoteDto {
  @IsString()
  body: string;
}
