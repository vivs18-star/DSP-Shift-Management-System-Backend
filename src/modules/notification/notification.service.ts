import { BadRequestException, Injectable } from '@nestjs/common';
import { successResponse } from '@common/utils';
import { DEFAULT_PREFERRED_LANGUAGE } from '@common/constants/preferred-language';
import { User } from '@modules/user/entities/user.entity';
import { TranslationService } from '@shared/translation/translation.service';
import { NotificationGateway } from './notification.gateway';
import { generateSocketId } from '@helper/generateSocketId';
import { Notification } from './entity/notification.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, MoreThan, Repository, In, Not } from 'typeorm';
import {
  NotificationPayload,
  NotificationStatus,
  NotificatinEvent,
} from './types';
import { UpdateNotificationDTO } from './dto/index.dto';
import { NotificationPreferenceService } from './notification-preference.service';
import {
  dbEventTypesForBucketFilter,
  KNOWN_NOTIFICATION_EVENTS,
  LEGACY_SHIFT_RUNNING_REMINDER_EVENT,
  NOTIFICATION_EVENT_GROUP_ORDER,
} from './notification-event-group.config';

/** At most one shift-running reminder per visit+event within this window. */
export const SHIFT_RUNNING_REMINDER_DEDUPE_WINDOW_MS = 60 * 60 * 1000;

const SHIFT_RUNNING_DEDUPE_EVENTS = new Set<string>([
  NotificatinEvent.SHIFT_IS_RUNNING,
  LEGACY_SHIFT_RUNNING_REMINDER_EVENT,
]);

const NOTIFICATION_DEEP_LINK_MARKER_RE =
  /<!--rg-(?:action-item|blackout-exception|form-template|ticket):[0-9a-f-]+-->/gi;

function splitNotificationMessage(message: string): {
  visibleMessage: string;
  markers: string[];
} {
  const markers = message.match(NOTIFICATION_DEEP_LINK_MARKER_RE) ?? [];
  return {
    visibleMessage: message
      .replace(NOTIFICATION_DEEP_LINK_MARKER_RE, '')
      .trimEnd(),
    markers,
  };
}

@Injectable()
export class NotificationService {
  constructor(
    private readonly socket: NotificationGateway,
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly notificationPreferenceService: NotificationPreferenceService,
    private readonly translation: TranslationService,
  ) {}

  private emitNotification(userId: string) {
    this.socket.server.to(generateSocketId(userId)).emit('notification');
  }

  private emitRoomNotification(socketIds: string[]) {
    this.socket.server.to(socketIds).emit('notification');
  }

  private async resolveViewerLanguage(userId: string) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: { id: true, preferredLanguage: true },
    });

    return this.translation.resolveViewerLanguage(user?.preferredLanguage);
  }

  private async localizeNotificationsForViewer(
    notifications: Notification[],
    userId: string,
  ): Promise<Notification[]> {
    if (notifications.length === 0) {
      return notifications;
    }

    const viewerLanguage = await this.resolveViewerLanguage(userId);
    if (viewerLanguage === DEFAULT_PREFERRED_LANGUAGE) {
      return notifications;
    }

    const sourceLanguage = DEFAULT_PREFERRED_LANGUAGE;
    const requests = notifications.flatMap((notification) => {
      const items: Array<{
        text: string;
        from: typeof sourceLanguage;
        to: typeof viewerLanguage;
      }> = [];
      const title = notification.title?.trim() ?? '';
      const { visibleMessage } = splitNotificationMessage(
        notification.message?.trim() ?? '',
      );

      if (title) {
        items.push({ text: title, from: sourceLanguage, to: viewerLanguage });
      }
      if (visibleMessage) {
        items.push({
          text: visibleMessage,
          from: sourceLanguage,
          to: viewerLanguage,
        });
      }

      return items;
    });

    if (requests.length === 0) {
      return notifications;
    }

    const translatedByKey = await this.translation.translateMany(requests);

    return notifications.map((notification) => {
      const title = notification.title ?? '';
      const message = notification.message ?? '';
      const { visibleMessage, markers } = splitNotificationMessage(message);
      const titleKey = this.translation.cacheKey(
        sourceLanguage,
        viewerLanguage,
        title.trim(),
      );
      const messageKey = this.translation.cacheKey(
        sourceLanguage,
        viewerLanguage,
        visibleMessage.trim(),
      );
      const localizedMessage =
        translatedByKey.get(messageKey) ?? visibleMessage;

      return {
        ...notification,
        title: translatedByKey.get(titleKey) ?? title,
        message:
          markers.length > 0
            ? `${localizedMessage} ${markers.join(' ')}`.trim()
            : localizedMessage,
      };
    });
  }

  /**
   * Shift-running reminders fire from the DSP client on a timer. Without
   * dedupe, a bug (or a multi-tab session) can insert hundreds of rows per
   * shift. Skip when the same user already has this visit+event within the
   * last hour.
   */
  private async hasRecentShiftRunningReminder(
    userId: string,
    event: NotificatinEvent | string,
    visitId: string,
  ): Promise<boolean> {
    if (!SHIFT_RUNNING_DEDUPE_EVENTS.has(event)) {
      return false;
    }

    const since = new Date(
      Date.now() - SHIFT_RUNNING_REMINDER_DEDUPE_WINDOW_MS,
    );
    const existing = await this.notificationRepository.findOne({
      where: {
        userId,
        visitId,
        event: event as NotificatinEvent,
        createdAt: MoreThan(since),
      },
      select: ['id'],
    });
    return Boolean(existing);
  }

  async saveNotification(userId: string, data: NotificationPayload) {
    const { event, title, message, channel, visitId } = data;
    if (!event || !title || !message) {
      throw new BadRequestException('Invalid notification data');
    }
    const shouldNotify =
      await this.notificationPreferenceService.shouldNotifyEvent(userId, event);
    if (!shouldNotify) {
      return null;
    }

    const resolvedVisitId =
      typeof visitId === 'string' && visitId.trim() ? visitId.trim() : null;

    if (
      resolvedVisitId &&
      (await this.hasRecentShiftRunningReminder(userId, event, resolvedVisitId))
    ) {
      return null;
    }

    const notificationPayload: NotificationPayload = {
      userId,
      event,
      title,
      message,
      channel: channel || 'IN_APP',
      ...(resolvedVisitId ? { visitId: resolvedVisitId } : {}),
    };
    try {
      return await this.notificationRepository.save(notificationPayload);
    } catch (_error) {
      throw new BadRequestException('Failed to emit and save notification');
    }
  }

  async saveAndEmitNotification(userId: string, data: NotificationPayload) {
    const notification = await this.saveNotification(userId, data);
    if (notification) {
      this.emitNotification(userId);
    }
    return notification;
  }

  /**
   * Persists a required system notice regardless of the user's optional
   * notification preferences. Use only for decisions or alerts the product
   * explicitly promises to deliver.
   */
  async saveAndEmitRequiredNotification(
    userId: string,
    data: NotificationPayload,
  ) {
    const { event, title, message, channel } = data;
    if (!userId || !event || !title || !message) {
      throw new BadRequestException('Invalid notification data');
    }

    try {
      const notification = await this.notificationRepository.save({
        userId,
        event,
        title,
        message,
        channel: channel || 'IN_APP',
      });
      this.emitNotification(userId);
      return notification;
    } catch (_error) {
      throw new BadRequestException('Failed to emit and save notification');
    }
  }

  async saveAndEmitBulkNotifications(data: NotificationPayload[]) {
    const filteredData =
      await this.notificationPreferenceService.filterPayloadsByPreference(
        data,
        (item) => item.event,
      );

    if (filteredData.length === 0) {
      return [];
    }

    const userIds = [
      ...new Set(filteredData.map((item: NotificationPayload) => item.userId)),
    ];

    const notificationPayloads = filteredData.map(
      (item: NotificationPayload) => {
        return {
          userId: item.userId,
          event: item.event,
          title: item.title,
          message: item.message,
          channel: item.channel || 'IN_APP',
        };
      },
    );

    try {
      const savedNotifications =
        await this.notificationRepository.save(notificationPayloads);
      const userSocketIds = userIds.map((userId) => generateSocketId(userId));
      this.emitRoomNotification(userSocketIds);
      return savedNotifications;
    } catch (_error) {
      throw new BadRequestException('Failed to emit and save notifications');
    }
  }

  async saveAndEmitRequiredBulkNotifications(data: NotificationPayload[]) {
    if (data.length === 0) return [];

    const notificationPayloads = data.map((item) => ({
      userId: item.userId,
      event: item.event,
      title: item.title,
      message: item.message,
      channel: item.channel || 'IN_APP',
    }));

    try {
      const savedNotifications =
        await this.notificationRepository.save(notificationPayloads);
      const socketIds = [
        ...new Set(data.map((item) => item.userId).filter(Boolean)),
      ].map((userId) => generateSocketId(userId));
      this.emitRoomNotification(socketIds);
      return savedNotifications;
    } catch (_error) {
      throw new BadRequestException('Failed to emit and save notifications');
    }
  }

  async getAllNotifications(
    userId: string,
    options?: {
      page?: string;
      limit?: string;
      all?: boolean;
      event?: NotificatinEvent;
      status?: NotificationStatus;
    },
  ) {
    if (!userId) {
      throw new BadRequestException('Invalid notification data');
    }

    const page = Math.max(1, Number(options?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(options?.limit) || 20));
    const skip = (page - 1) * limit;
    const all = options?.all === true;

    try {
      const eventTypes = options?.event
        ? dbEventTypesForBucketFilter(options.event)
        : null;

      const where: FindOptionsWhere<Notification> = {
        userId,
        status:
          options?.status === NotificationStatus.UNREAD ||
          options?.status === NotificationStatus.READ
            ? options.status
            : Not(NotificationStatus.CLEARED),
      };

      if (eventTypes) {
        // Legacy rows (e.g. SHIFT_RUNNING_REMINDER) are stored as varchar but typed as NotificatinEvent on the entity.
        where.event =
          eventTypes.length === 1
            ? (eventTypes[0] as NotificatinEvent)
            : In(eventTypes as NotificatinEvent[]);
      }

      const [notifications, total] =
        await this.notificationRepository.findAndCount({
          where,
          order: { createdAt: 'DESC' },
          ...(all ? {} : { skip, take: limit }),
        });

      const localizedNotifications = await this.localizeNotificationsForViewer(
        notifications,
        userId,
      );

      return successResponse(
        all
          ? localizedNotifications
          : {
              data: localizedNotifications,
              total,
              page,
              limit,
              hasMore: skip + notifications.length < total,
            },
      );
    } catch (_error) {
      throw new BadRequestException('Failed to fetch notifications');
    }
  }

  /**
   * Aggregate non-cleared notifications by event_type for List-view buckets.
   */
  async getEventGroupSummaries(userId: string) {
    if (!userId) {
      throw new BadRequestException('Invalid user data');
    }

    try {
      const rawRows = await this.notificationRepository
        .createQueryBuilder('n')
        .select('n.event', 'event')
        .addSelect('COUNT(*)', 'total')
        .addSelect(
          `SUM(CASE WHEN n.status = :unread THEN 1 ELSE 0 END)`,
          'unread',
        )
        .addSelect('MAX(n.createdAt)', 'mostRecentAt')
        .where('n.userId = :userId', { userId })
        .andWhere('n.status != :cleared', {
          cleared: NotificationStatus.CLEARED,
        })
        .andWhere('n.deletedAt IS NULL')
        .setParameter('unread', NotificationStatus.UNREAD)
        .groupBy('n.event')
        .getRawMany<Record<string, unknown>>();

      const byEvent = new Map<
        string,
        { total: number; unread: number; mostRecentAt: string | null }
      >();

      for (const row of rawRows) {
        const event = typeof row.event === 'string' ? row.event : '';
        const eventKey =
          event === LEGACY_SHIFT_RUNNING_REMINDER_EVENT
            ? NotificatinEvent.SHIFT_IS_RUNNING
            : event;
        const total = Number(row.total) || 0;
        const unread = Number(row.unread) || 0;
        const rawMostRecent = row.mostRecentAt ?? row.mostrecentat ?? null;
        const mostRecentAt = rawMostRecent
          ? new Date(rawMostRecent as string | Date).toISOString()
          : null;

        const existing = byEvent.get(eventKey);
        if (!existing) {
          byEvent.set(eventKey, { total, unread, mostRecentAt });
          continue;
        }

        existing.total += total;
        existing.unread += unread;
        if (
          mostRecentAt &&
          (!existing.mostRecentAt ||
            new Date(mostRecentAt).getTime() >
              new Date(existing.mostRecentAt).getTime())
        ) {
          existing.mostRecentAt = mostRecentAt;
        }
      }

      const orderedKnown = NOTIFICATION_EVENT_GROUP_ORDER.flatMap((event) => {
        const stats = byEvent.get(event);
        byEvent.delete(event);
        if (!stats || stats.total <= 0) {
          return [];
        }
        return [
          {
            id: event,
            total: stats.total,
            unread: stats.unread,
            mostRecentAt: stats.mostRecentAt,
          },
        ];
      });

      const legacyExtras = [...byEvent.entries()]
        .filter(
          ([event, stats]) =>
            !KNOWN_NOTIFICATION_EVENTS.has(event) && stats.total > 0,
        )
        .map(([event, stats]) => ({
          id: event,
          total: stats.total,
          unread: stats.unread,
          mostRecentAt: stats.mostRecentAt,
        }))
        .sort((a, b) => {
          const aMs = a.mostRecentAt ? new Date(a.mostRecentAt).getTime() : 0;
          const bMs = b.mostRecentAt ? new Date(b.mostRecentAt).getTime() : 0;
          return bMs - aMs;
        });

      // Remaining known events that were not in the fixed order (defensive).
      const remainingKnown = [...byEvent.entries()]
        .filter(
          ([event, stats]) =>
            KNOWN_NOTIFICATION_EVENTS.has(event) && stats.total > 0,
        )
        .map(([event, stats]) => ({
          id: event,
          total: stats.total,
          unread: stats.unread,
          mostRecentAt: stats.mostRecentAt,
        }));

      return successResponse([
        ...orderedKnown,
        ...remainingKnown,
        ...legacyExtras,
      ]);
    } catch (_error) {
      throw new BadRequestException(
        'Failed to fetch notification event groups',
      );
    }
  }

  async getUnreadCount(userId: string) {
    if (!userId) {
      throw new BadRequestException('Invalid user data');
    }

    try {
      const count = await this.notificationRepository.count({
        where: { userId, status: NotificationStatus.UNREAD },
      });
      return successResponse({ count });
    } catch (_error) {
      throw new BadRequestException(
        'Failed to fetch unread notification count',
      );
    }
  }

  private parseSyncTime(lastSyncTime: string): Date {
    const trimmed = lastSyncTime.trim();
    const numeric = Number(trimmed);

    if (/^\d+$/.test(trimmed) && !Number.isNaN(numeric)) {
      return new Date(numeric);
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException('Invalid sync timestamp');
    }

    return parsed;
  }

  async getNotificationsAfterTime(userId: string, lastSyncTime: string) {
    if (!userId || !lastSyncTime) {
      throw new BadRequestException('Invalid notification data');
    }

    try {
      const syncDate = this.parseSyncTime(lastSyncTime);
      const notifications = await this.notificationRepository.find({
        where: {
          userId,
          createdAt: MoreThan(syncDate),
          status: Not(NotificationStatus.CLEARED),
        },
        order: { createdAt: 'DESC' },
      });
      const localizedNotifications = await this.localizeNotificationsForViewer(
        notifications,
        userId,
      );
      return successResponse(localizedNotifications);
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException('Failed to fetch notifications');
    }
  }

  async updateNotificationStatus(
    userId: string,
    notificationDTOs: UpdateNotificationDTO[],
  ) {
    if (!userId) {
      throw new BadRequestException('Invalid notification data');
    }

    if (notificationDTOs.length === 0) {
      return;
    }

    try {
      const ids = notificationDTOs.map((val) => val.id);

      // Fetch existing notifications that belong to the user
      const notificationsToUpdate = await this.notificationRepository.find({
        where: { userId, id: In(ids) },
      });

      if (notificationsToUpdate.length === 0) {
        return [];
      }

      // Map updates from DTOs to entities
      const updatedEntities = notificationsToUpdate.map((notification) => {
        const dto = notificationDTOs.find((d) => d.id === notification.id);
        if (dto) {
          return {
            ...notification,
            ...dto,
            userId, // Enforce ownership
          };
        }
        return notification;
      });

      return await this.notificationRepository.save(updatedEntities);
    } catch (_error) {
      throw new BadRequestException('Failed to update notification status');
    }
  }

  async markAsRead(userId: string, ids: string[]) {
    if (!userId) {
      throw new BadRequestException('Invalid user data');
    }
    if (ids.length === 0) {
      return { affected: 0 };
    }

    try {
      const result = await this.notificationRepository.update(
        { userId, id: In(ids), status: NotificationStatus.UNREAD },
        { status: NotificationStatus.READ },
      );
      return result;
    } catch (_error) {
      throw new BadRequestException('Failed to mark notifications as read');
    }
  }

  async markAllAsRead(userId: string) {
    if (!userId) {
      throw new BadRequestException('Invalid user data');
    }

    try {
      const result = await this.notificationRepository.update(
        { userId, status: NotificationStatus.UNREAD },
        { status: NotificationStatus.READ },
      );
      return result;
    } catch (_error) {
      throw new BadRequestException('Failed to mark all notifications as read');
    }
  }

  async markAllAsCleared(userId: string) {
    if (!userId) {
      throw new BadRequestException('Invalid user data');
    }

    try {
      const result = await this.notificationRepository.update(
        { userId },
        { status: NotificationStatus.CLEARED },
      );
      return result;
    } catch (_error) {
      throw new BadRequestException(
        'Failed to mark all notifications as cleared',
      );
    }
  }
}
