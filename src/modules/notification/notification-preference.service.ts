import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserNotificationPreference } from './entity/user-notification-preference.entity';
import { NotificatinEvent, NotificationPreferenceCategory } from './types';
import { LEGACY_SHIFT_RUNNING_REMINDER_EVENT } from './notification-event-group.config';

export type NotificationPreferenceSettings = {
  shiftReminders: boolean;
  messages: boolean;
  actionCenter: boolean;
  forms: boolean;
};

const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferenceSettings = {
  shiftReminders: true,
  messages: true,
  actionCenter: true,
  forms: true,
};

@Injectable()
export class NotificationPreferenceService {
  constructor(
    @InjectRepository(UserNotificationPreference)
    private readonly preferenceRepository: Repository<UserNotificationPreference>,
  ) {}

  async getForUser(userId: string): Promise<NotificationPreferenceSettings> {
    const preference = await this.preferenceRepository.findOne({
      where: { userId },
    });

    if (!preference) {
      return { ...DEFAULT_NOTIFICATION_PREFERENCES };
    }

    return this.toResponse(preference);
  }

  async updateForUser(
    userId: string,
    settings: NotificationPreferenceSettings,
  ): Promise<NotificationPreferenceSettings> {
    const saved = await this.preferenceRepository.save({
      userId,
      ...settings,
    });

    return this.toResponse(saved);
  }

  getCategoryForEvent(
    event: NotificatinEvent,
  ): NotificationPreferenceCategory | null {
    // Legacy client event stored as varchar; not in NotificatinEvent enum.
    if ((event as string) === LEGACY_SHIFT_RUNNING_REMINDER_EVENT) {
      return NotificationPreferenceCategory.SHIFT_REMINDERS;
    }

    switch (event) {
      case NotificatinEvent.SHIFT_IS_RUNNING:
      case NotificatinEvent.LONG_SHIFT_CLOCK_OUT:
      case NotificatinEvent.CLOCK_OUT_REMINDER:
      case NotificatinEvent.REMAINING_HOURS_ALERT:
      case NotificatinEvent.CLIENT_ASSIGNED:
      case NotificatinEvent.SHIFT_TIME_OVERLAP:
      case NotificatinEvent.SHIFT_HANDOFF_AVAILABLE:
        return NotificationPreferenceCategory.SHIFT_REMINDERS;
      case NotificatinEvent.TASK_LIFECYCLE:
      case NotificatinEvent.CARE_PLAN_VERSION_UPDATED:
      case NotificatinEvent.CLIENT_CARE_CHANGE_ACK_REQUIRED:
      case NotificatinEvent.CARE_PLAN_RENEWAL_DUE:
      case NotificatinEvent.ACTION_CENTER_UPDATE:
      case NotificatinEvent.SUPPORT_TICKET_UPDATE:
      case NotificatinEvent.HUMAN_REVIEW_UPDATE:
        return NotificationPreferenceCategory.ACTION_CENTER;
      case NotificatinEvent.FORM_ASSIGNED:
        return NotificationPreferenceCategory.FORMS;
      default:
        return null;
    }
  }

  async shouldNotifyEvent(
    userId: string,
    event: NotificatinEvent,
  ): Promise<boolean> {
    const category = this.getCategoryForEvent(event);
    if (!category) {
      return true;
    }

    return this.shouldNotifyCategory(userId, category);
  }

  async shouldNotifyCategory(
    userId: string,
    category: NotificationPreferenceCategory,
  ): Promise<boolean> {
    const preferences = await this.getForUser(userId);
    return preferences[category];
  }

  async filterUserIdsByCategory(
    userIds: string[],
    category: NotificationPreferenceCategory,
  ): Promise<string[]> {
    const uniqueUserIds = [...new Set(userIds.filter(Boolean))];
    if (uniqueUserIds.length === 0) {
      return [];
    }

    const preferences = await this.preferenceRepository.find({
      where: uniqueUserIds.map((userId) => ({ userId })),
    });
    const preferenceMap = new Map(
      preferences.map((preference) => [preference.userId, preference]),
    );

    return uniqueUserIds.filter((userId) => {
      const preference = preferenceMap.get(userId);
      if (!preference) {
        return true;
      }
      return this.toResponse(preference)[category];
    });
  }

  async filterPayloadsByPreference<T extends { userId?: string }>(
    payloads: T[],
    getEvent: (payload: T) => NotificatinEvent,
  ): Promise<T[]> {
    const filtered: T[] = [];

    for (const payload of payloads) {
      if (!payload.userId) {
        continue;
      }
      const shouldNotify = await this.shouldNotifyEvent(
        payload.userId,
        getEvent(payload),
      );
      if (shouldNotify) {
        filtered.push(payload);
      }
    }

    return filtered;
  }

  private toResponse(
    preference: UserNotificationPreference,
  ): NotificationPreferenceSettings {
    return {
      shiftReminders: preference.shiftReminders,
      messages: preference.messages,
      actionCenter: preference.actionCenter,
      forms: preference.forms,
    };
  }
}
