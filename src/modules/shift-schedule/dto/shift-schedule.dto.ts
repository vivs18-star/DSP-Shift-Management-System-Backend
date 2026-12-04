import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { ShiftScheduleFrequency } from '../shift-schedule.types';

export class ShiftScheduleRecurrenceDto {
  @IsIn(['WEEKLY', 'BIWEEKLY', 'DAILY', 'EVERY_N_DAYS'])
  frequency: ShiftScheduleFrequency;

  @IsInt()
  @Min(1)
  @Max(365)
  interval: number;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek?: number[];

  @IsString()
  startDate: string;

  @IsString()
  endDate: string;
}

export class ScheduleSlotDto {
  @IsUUID()
  dspId: string;

  @IsIn([1, 2])
  slotOrder: 1 | 2;
}

export class CreateShiftScheduleDto {
  @IsUUID()
  clientId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ScheduleSlotDto)
  slots: ScheduleSlotDto[];

  @IsString()
  startTime: string;

  @IsString()
  endTime: string;

  @ValidateNested()
  @Type(() => ShiftScheduleRecurrenceDto)
  recurrence: ShiftScheduleRecurrenceDto;

  @IsOptional()
  @IsString()
  serviceType?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateShiftScheduleDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScheduleSlotDto)
  slots?: ScheduleSlotDto[];

  @IsOptional()
  @IsString()
  startTime?: string;

  @IsOptional()
  @IsString()
  endTime?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ShiftScheduleRecurrenceDto)
  recurrence?: ShiftScheduleRecurrenceDto;

  @IsOptional()
  @IsString()
  serviceType?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CancelShiftOccurrenceDto {
  @IsString()
  occurrenceDate: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class CancelMultipleShiftOccurrenceItemDto {
  @IsUUID()
  scheduleId: string;

  @IsString()
  occurrenceDate: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class CancelMultipleShiftOccurrencesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CancelMultipleShiftOccurrenceItemDto)
  occurrences: CancelMultipleShiftOccurrenceItemDto[];
}

export class CreateScheduleExceptionDto {
  @IsString()
  occurrenceDate: string;

  @IsIn(['SKIP', 'RESCHEDULE'])
  type: 'SKIP' | 'RESCHEDULE';

  @IsOptional()
  @IsISO8601()
  newStartAt?: string;

  @IsOptional()
  @IsISO8601()
  newEndAt?: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class RescheduleShiftOccurrenceDto {
  @IsString()
  occurrenceDate: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ScheduleSlotDto)
  slots: ScheduleSlotDto[];

  @IsString()
  startTime: string;

  @IsString()
  endTime: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CalendarQueryDto {
  @IsString()
  start: string;

  @IsString()
  end: string;

  @IsOptional()
  @IsUUID()
  dspId?: string;

  @IsOptional()
  @IsUUID()
  clientId?: string;
}
