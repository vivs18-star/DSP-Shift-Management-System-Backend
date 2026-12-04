import { IsString } from 'class-validator';

/** Body may be empty when the reply is attachment-only. */
export class CreateSupportTicketMessageDto {
  @IsString()
  body: string;
}
