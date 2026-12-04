import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsNumberString,
  IsOptional,
  IsString,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { NotificatinEvent, NotificationStatus } from '../types';

export class NotificationDTO {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsString()
  event: NotificatinEvent;

  @IsString()
  title: string;

  @IsString()
  message: string;

  @IsString()
  status?: NotificationStatus;

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  visitId?: string | null;
}

export class CreateNotificationDTO extends NotificationDTO {
  @IsOptional()
  id: string | undefined;

  @IsNumber()
  @IsOptional()
  isChanged: number;

  @IsNotEmpty()
  @IsString()
  createdAt: string;
}

export class UpdateNotificationDTO extends NotificationDTO {
  @IsString()
  @IsNotEmpty()
  id: string;

  @IsNumber()
  @IsOptional()
  isChanged: number;
}

export class ListNotificationsDto {
  @IsOptional()
  @IsNumberString()
  page?: string;

  @IsOptional()
  @IsNumberString()
  limit?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  all?: boolean;

  /** Filter list to a single notification event_type bucket. */
  @IsOptional()
  @IsEnum(NotificatinEvent)
  event?: NotificatinEvent;

  /** When set, only notifications with this status (e.g. UNREAD for the Unread tab). */
  @IsOptional()
  @IsEnum(NotificationStatus)
  status?: NotificationStatus;
}
