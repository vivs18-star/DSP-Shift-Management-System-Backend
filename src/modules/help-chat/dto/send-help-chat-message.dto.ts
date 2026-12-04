import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class SendHelpChatMessageDto {
  @IsString()
  @MaxLength(4000)
  message: string;

  @IsOptional()
  @IsBoolean()
  confirm?: boolean;

  /** Explicit user request for live/human support (creates support ticket). */
  @IsOptional()
  @IsBoolean()
  escalate?: boolean;
}
