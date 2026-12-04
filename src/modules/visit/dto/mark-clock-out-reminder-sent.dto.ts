import { IsIn, IsOptional } from 'class-validator';

export class MarkClockOutReminderSentDto {
  @IsOptional()
  @IsIn(['geofence', 'hours'])
  reason?: 'geofence' | 'hours';
}
