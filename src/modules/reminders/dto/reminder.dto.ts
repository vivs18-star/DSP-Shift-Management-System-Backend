import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ReminderOccurrenceType } from '../entities/reminder-acknowledgement.entity';

export class CreateReminderDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  title: string;

  @IsString()
  @IsNotEmpty()
  body: string;

  @IsBoolean()
  isRequired: boolean;
}

export class UpdateReminderDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  title?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  body?: string;

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ClientReminderAssignmentDto {
  @IsUUID()
  reminderId: string;

  @IsBoolean()
  beginningOfShift: boolean;

  @IsBoolean()
  endOfShift: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  intervalHours?: number | null;
}

export class UpdateClientReminderAssignmentsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ClientReminderAssignmentDto)
  assignments: ClientReminderAssignmentDto[];
}

export class DueRemindersQueryDto {
  @IsUUID()
  visitId: string;

  @IsEnum(ReminderOccurrenceType)
  eventType: ReminderOccurrenceType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  elapsedHours?: number;
}

export class AcknowledgeReminderDto {
  @IsUUID()
  assignmentId: string;

  @IsUUID()
  visitId: string;

  @IsEnum(ReminderOccurrenceType)
  occurrenceType: ReminderOccurrenceType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  occurrenceKey: string;
}
