import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from '@modules/user/entities/user.entity';
import { TranslationService } from '@shared/translation/translation.service';
import { Notification } from './entity/notification.entity';
import { NotificationPreferenceService } from './notification-preference.service';
import { NotificationService } from './notification.service';
import { NotificationGateway } from './notification.gateway';
import { NotificatinEvent, NotificationStatus } from './types';
import { In } from 'typeorm';

describe('NotificationService', () => {
  let service: NotificationService;
  const queryBuilder = {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    setParameter: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawMany: jest.fn(),
  };
  const notificationRepository = {
    save: jest.fn(),
    findAndCount: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    createQueryBuilder: jest.fn(() => queryBuilder),
  };
  const userRepository = {
    findOne: jest.fn(),
  };
  const translationService = {
    resolveViewerLanguage: jest.fn().mockReturnValue('en'),
    localizeNotificationFieldsForViewer: jest.fn(),
    cacheKey: jest.fn(
      (from: string, to: string, text: string) => `${from}:${to}:${text}`,
    ),
    translateMany: jest.fn(),
  };
  const notificationPreferenceService = {
    shouldNotifyEvent: jest.fn(),
    filterPayloadsByPreference: jest.fn(),
  };
  const gateway = {
    server: {
      to: jest.fn().mockReturnThis(),
      emit: jest.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationService,
        {
          provide: NotificationGateway,
          useValue: gateway,
        },
        {
          provide: getRepositoryToken(Notification),
          useValue: notificationRepository,
        },
        {
          provide: getRepositoryToken(User),
          useValue: userRepository,
        },
        {
          provide: TranslationService,
          useValue: translationService,
        },
        {
          provide: NotificationPreferenceService,
          useValue: notificationPreferenceService,
        },
      ],
    }).compile();

    service = module.get<NotificationService>(NotificationService);
    jest.clearAllMocks();
    translationService.resolveViewerLanguage.mockReturnValue('en');
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('skips saving and emitting when a user disables the event category', async () => {
    notificationPreferenceService.shouldNotifyEvent.mockResolvedValue(false);

    const result = await service.saveAndEmitNotification('user-1', {
      event: NotificatinEvent.SHIFT_IS_RUNNING,
      title: 'Shift reminder',
      message: 'Reminder',
    });

    expect(result).toBeNull();
    expect(notificationRepository.save).not.toHaveBeenCalled();
    expect(gateway.server.to).not.toHaveBeenCalled();
  });

  it('dedupes shift-running reminders by visit and event within one hour', async () => {
    notificationPreferenceService.shouldNotifyEvent.mockResolvedValue(true);
    notificationRepository.findOne.mockResolvedValue({ id: 'existing-1' });

    const result = await service.saveAndEmitNotification('user-1', {
      event: 'SHIFT_RUNNING_REMINDER' as NotificatinEvent,
      title: 'Shift Running',
      message: 'Still on shift',
      visitId: 'visit-1',
    });

    expect(result).toBeNull();
    expect(notificationRepository.findOne).toHaveBeenCalled();
    expect(notificationRepository.save).not.toHaveBeenCalled();
    expect(gateway.server.to).not.toHaveBeenCalled();
  });

  it('saves a shift-running reminder when no recent visit+event row exists', async () => {
    notificationPreferenceService.shouldNotifyEvent.mockResolvedValue(true);
    notificationRepository.findOne.mockResolvedValue(null);
    notificationRepository.save.mockResolvedValue({ id: 'new-1' });

    const result = await service.saveAndEmitNotification('user-1', {
      event: 'SHIFT_RUNNING_REMINDER' as NotificatinEvent,
      title: 'Shift Running',
      message: 'Still on shift',
      visitId: 'visit-1',
    });

    expect(result).toEqual({ id: 'new-1' });
    expect(notificationRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        visitId: 'visit-1',
        event: 'SHIFT_RUNNING_REMINDER',
        channel: 'IN_APP',
      }),
    );
    expect(gateway.server.to).toHaveBeenCalled();
  });

  it('filters bulk notifications before saving and emitting', async () => {
    const enabledPayload = {
      userId: 'user-1',
      event: NotificatinEvent.FORM_ASSIGNED,
      title: 'New Form',
      message: 'A new form is available.',
    };
    notificationPreferenceService.filterPayloadsByPreference.mockResolvedValue([
      enabledPayload,
    ]);
    notificationRepository.save.mockResolvedValue([enabledPayload]);

    const result = await service.saveAndEmitBulkNotifications([
      enabledPayload,
      {
        userId: 'user-2',
        event: NotificatinEvent.FORM_ASSIGNED,
        title: 'New Form',
        message: 'A new form is available.',
      },
    ]);

    expect(notificationRepository.save).toHaveBeenCalledWith([
      {
        ...enabledPayload,
        channel: 'IN_APP',
      },
    ]);
    expect(gateway.server.to).toHaveBeenCalledTimes(1);
    expect(result).toEqual([enabledPayload]);
  });

  it('preserves deep-link markers while localizing notification copy', async () => {
    const actionItemId = '11111111-2222-3333-4444-555555555555';
    const marker = `<!--rg-action-item:${actionItemId}-->`;
    translationService.resolveViewerLanguage.mockReturnValue('es');
    translationService.translateMany.mockResolvedValue(
      new Map([
        ['en:es:GEO Fence Violation', 'Violación de geocerca'],
        [
          'en:es:A new Action Center alert is available for review.',
          'Hay una nueva alerta disponible para revisión.',
        ],
      ]),
    );
    notificationRepository.findAndCount.mockResolvedValue([
      [
        {
          id: 'notification-1',
          userId: 'user-1',
          event: NotificatinEvent.ACTION_CENTER_UPDATE,
          title: 'GEO Fence Violation',
          message: `A new Action Center alert is available for review. ${marker}`,
          channel: `ac:${actionItemId}`,
        },
      ],
      1,
    ]);

    const response = (await service.getAllNotifications('user-1')) as {
      data: { data: Array<{ message: string; channel: string }> };
    };

    expect(response.data.data[0]).toMatchObject({
      message: `Hay una nueva alerta disponible para revisión. ${marker}`,
      channel: `ac:${actionItemId}`,
    });
  });

  it('marks specific unread notifications as read', async () => {
    notificationRepository.update.mockResolvedValue({ affected: 2 });

    const result = await service.markAsRead('user-1', ['n1', 'n2']);

    expect(notificationRepository.update).toHaveBeenCalledWith(
      {
        userId: 'user-1',
        id: In(['n1', 'n2']),
        status: NotificationStatus.UNREAD,
      },
      { status: NotificationStatus.READ },
    );
    expect(result).toEqual({ affected: 2 });
  });

  it('returns early when markAsRead receives no ids', async () => {
    const result = await service.markAsRead('user-1', []);

    expect(result).toEqual({ affected: 0 });
    expect(notificationRepository.update).not.toHaveBeenCalled();
  });

  it('marks all unread notifications as read for a user', async () => {
    notificationRepository.update.mockResolvedValue({ affected: 5 });

    const result = await service.markAllAsRead('user-1');

    expect(notificationRepository.update).toHaveBeenCalledWith(
      { userId: 'user-1', status: NotificationStatus.UNREAD },
      { status: NotificationStatus.READ },
    );
    expect(result).toEqual({ affected: 5 });
  });

  it('rejects markAllAsRead without a user id', async () => {
    await expect(service.markAllAsRead('')).rejects.toThrow(
      'Invalid user data',
    );
  });

  it('filters notifications by event bucket when provided', async () => {
    notificationRepository.findAndCount.mockResolvedValue([[], 0]);
    translationService.resolveViewerLanguage.mockReturnValue('en');

    await service.getAllNotifications('user-1', {
      page: '1',
      limit: '20',
      event: NotificatinEvent.SHIFT_TIME_OVERLAP,
    });

    expect(notificationRepository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          event: NotificatinEvent.SHIFT_TIME_OVERLAP,
        }),
      }),
    );
  });

  it('filters notifications by unread status when requested', async () => {
    notificationRepository.findAndCount.mockResolvedValue([[], 0]);
    translationService.resolveViewerLanguage.mockReturnValue('en');

    await service.getAllNotifications('user-1', {
      page: '1',
      limit: '20',
      event: NotificatinEvent.SHIFT_IS_RUNNING,
      status: NotificationStatus.UNREAD,
    });

    expect(notificationRepository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          status: NotificationStatus.UNREAD,
          event: In([
            NotificatinEvent.SHIFT_IS_RUNNING,
            'SHIFT_RUNNING_REMINDER',
          ]),
        }),
      }),
    );
  });

  it('includes legacy SHIFT_RUNNING_REMINDER when filtering Shift Running bucket', async () => {
    notificationRepository.findAndCount.mockResolvedValue([[], 0]);
    translationService.resolveViewerLanguage.mockReturnValue('en');

    await service.getAllNotifications('user-1', {
      page: '1',
      limit: '20',
      event: NotificatinEvent.SHIFT_IS_RUNNING,
    });

    expect(notificationRepository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          event: In([
            NotificatinEvent.SHIFT_IS_RUNNING,
            'SHIFT_RUNNING_REMINDER',
          ]),
        }),
      }),
    );
  });

  it('aggregates event group summaries by event_type', async () => {
    queryBuilder.getRawMany.mockResolvedValue([
      {
        event: NotificatinEvent.ACTION_CENTER_UPDATE,
        total: '3',
        unread: '2',
        mostRecentAt: new Date('2026-10-14T10:00:00.000Z'),
      },
      {
        event: 'SHIFT_RUNNING_REMINDER',
        total: '1',
        unread: '0',
        mostRecentAt: new Date('2026-10-11T10:00:00.000Z'),
      },
    ]);

    const response = (await service.getEventGroupSummaries('user-1')) as {
      data: Array<{
        id: string;
        total: number;
        unread: number;
        mostRecentAt: string | null;
      }>;
    };

    const actionCenter = response.data.find(
      (row) => row.id === (NotificatinEvent.ACTION_CENTER_UPDATE as string),
    );
    expect(actionCenter).toMatchObject({
      id: NotificatinEvent.ACTION_CENTER_UPDATE,
      total: 3,
      unread: 2,
    });

    const shiftRunning = response.data.find(
      (row) => row.id === (NotificatinEvent.SHIFT_IS_RUNNING as string),
    );
    expect(shiftRunning).toMatchObject({
      id: NotificatinEvent.SHIFT_IS_RUNNING,
      total: 1,
      unread: 0,
    });
    expect(response.data).toHaveLength(2);
    expect(response.data.every((row) => row.total > 0)).toBe(true);
  });
});
