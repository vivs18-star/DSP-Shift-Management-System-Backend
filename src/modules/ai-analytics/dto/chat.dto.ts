import { Type } from 'class-transformer';
import {
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class AiAnalyticsChatMessageDto {
  @IsString()
  role: 'user' | 'assistant' | 'system';

  @IsString()
  @MaxLength(4000)
  content: string;
}

export class AiAnalyticsChatRequestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  message: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  conversation_id?: string;

  /** Structured filters — never baked into the message text. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  appointment_scope?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  time_window?: string;

  /** Deprecated — Postgres session is source of truth. */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AiAnalyticsChatMessageDto)
  conversation_history?: AiAnalyticsChatMessageDto[];
}

export class AiAnalyticsToolInvokeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  tool: string;

  @IsOptional()
  args?: Record<string, unknown>;
}
