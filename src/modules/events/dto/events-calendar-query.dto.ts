import { IsOptional, IsString, IsUUID } from 'class-validator';

export class EventsCalendarQueryDto {
  @IsString()
  start: string;

  @IsString()
  end: string;

  /** Admin-only: filter calendar to events visible to a specific user. */
  @IsOptional()
  @IsUUID()
  userId?: string;
}
