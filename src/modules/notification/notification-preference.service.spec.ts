import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UserNotificationPreference } from './entity/user-notification-preference.entity';
import { NotificationPreferenceService } from './notification-preference.service';
import { NotificatinEvent, NotificationPreferenceCategory } from './types';

describe('NotificationPreferenceService', () => {
  let service: NotificationPreferenceService;
  const preferenceRepository = {
    findOne: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationPreferenceService,
        {
          provide: getRepositoryToken(UserNotificationPreference),
          useValue: preferenceRepository,
        },
      ],
    }).compile();

    service = module.get(NotificationPreferenceService);
    jest.clearAllMocks();
  });

  it('defaults all preferences to enabled when a row does not exist', async () => {
    preferenceRepository.findOne.mockResolvedValue(null);

    await expect(service.getForUser('user-1')).resolves.toEqual({
      shiftReminders: true,
      messages: true,
      actionCenter: true,
      forms: true,
    });
  });

  it('maps notification events to preference categories', () => {
    expect(service.getCategoryForEvent(NotificatinEvent.SHIFT_IS_RUNNING)).toBe(
      NotificationPreferenceCategory.SHIFT_REMINDERS,
    );
    expect(
      service.getCategoryForEvent(NotificatinEvent.LONG_SHIFT_CLOCK_OUT),
    ).toBe(NotificationPreferenceCategory.SHIFT_REMINDERS);
    expect(service.getCategoryForEvent(NotificatinEvent.TASK_LIFECYCLE)).toBe(
      NotificationPreferenceCategory.ACTION_CENTER,
    );
    expect(service.getCategoryForEvent(NotificatinEvent.FORM_ASSIGNED)).toBe(
      NotificationPreferenceCategory.FORMS,
    );
  });

  it('filters users with disabled category preferences', async () => {
    preferenceRepository.find.mockResolvedValue([
      {
        userId: 'disabled-user',
        shiftReminders: true,
        messages: false,
        actionCenter: true,
        forms: true,
      },
    ]);

    await expect(
      service.filterUserIdsByCategory(
        ['enabled-user', 'disabled-user'],
        NotificationPreferenceCategory.MESSAGES,
      ),
    ).resolves.toEqual(['enabled-user']);
  });
});
