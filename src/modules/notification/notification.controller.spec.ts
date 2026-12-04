import { Test, TestingModule } from '@nestjs/testing';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';

describe('NotificationController', () => {
  let controller: NotificationController;
  const notificationService = {
    markAsRead: jest.fn(),
    markAllAsRead: jest.fn(),
    markAllAsCleared: jest.fn(),
    getUnreadCount: jest.fn(),
    getEventGroupSummaries: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [NotificationController],
      providers: [
        {
          provide: NotificationService,
          useValue: notificationService,
        },
      ],
    }).compile();

    controller = module.get<NotificationController>(NotificationController);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('marks selected notifications as read for the authenticated user', async () => {
    notificationService.markAsRead.mockResolvedValue({ affected: 1 });

    const result = await controller.markAsRead(
      { id: 'user-1' },
      {
        ids: ['n1'],
      },
    );

    expect(notificationService.markAsRead).toHaveBeenCalledWith('user-1', [
      'n1',
    ]);
    expect(result).toEqual({ affected: 1 });
  });

  it('marks all notifications as read for the authenticated user', async () => {
    notificationService.markAllAsRead.mockResolvedValue({ affected: 3 });

    const result = await controller.markAllAsRead({ id: 'user-1' });

    expect(notificationService.markAllAsRead).toHaveBeenCalledWith('user-1');
    expect(result).toEqual({ affected: 3 });
  });

  it('returns unread count for the authenticated user', async () => {
    notificationService.getUnreadCount.mockResolvedValue({
      data: { count: 4 },
    });

    const result = await controller.getUnreadCount({ id: 'user-1' });

    expect(notificationService.getUnreadCount).toHaveBeenCalledWith('user-1');
    expect(result).toEqual({ data: { count: 4 } });
  });

  it('returns event group summaries for the authenticated user', async () => {
    const groups = [
      {
        id: 'ACTION_CENTER_UPDATE',
        total: 2,
        unread: 1,
        mostRecentAt: '2026-10-14T10:00:00.000Z',
      },
    ];
    notificationService.getEventGroupSummaries.mockResolvedValue({
      data: groups,
    });

    const result = await controller.getEventGroupSummaries({
      id: 'user-1',
    });

    expect(notificationService.getEventGroupSummaries).toHaveBeenCalledWith(
      'user-1',
    );
    expect(result).toEqual({ data: groups });
  });
});
