import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsOptional,
  IsUUID,
} from 'class-validator';

export enum ClientNotePeriodDto {
  WEEKLY = 'weekly',
  MONTHLY = 'monthly',
  DAILY = 'daily',
  SHIFT = 'shift',
  RANGE = 'range',
}

export enum ClientNoteDetailDto {
  QUICK = 'quick',
  DETAILED = 'detailed',
  FULL = 'full',
}

export enum ClientNoteSourceDto {
  SHIFT_NOTES = 'shift_notes',
  GOAL_COMMENTS = 'goal_comments',
  CHAT_MESSAGES = 'chat_messages',
}

export class ClientNoteSummaryDto {
  @IsUUID()
  clientId: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  dspIds?: string[];

  @IsDateString()
  startDate: string;

  @IsDateString()
  endDate: string;

  @IsEnum(ClientNotePeriodDto)
  period: ClientNotePeriodDto;

  @IsEnum(ClientNoteDetailDto)
  detail: ClientNoteDetailDto;
}

export class ClientNoteSummaryWithSourcesDto extends ClientNoteSummaryDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @IsEnum(ClientNoteSourceDto, { each: true })
  sources: ClientNoteSourceDto[];
}
