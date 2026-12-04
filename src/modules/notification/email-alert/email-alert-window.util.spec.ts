import {
  isScheduledAlertDue,
  isWithinRecurringSendWindow,
  localClock,
} from './email-alert-window.util';
import { EmailAlertService } from './email-alert.service';
import { EmailAlertFrequencyConfig } from './email-alert.types';

const recurring: EmailAlertFrequencyConfig = {
  startTime: '09:00',
  endTime: '17:00',
  daysOfWeek: [1, 2, 3, 4, 5],
  intervalMinutes: 60,
  quietHours: { enabled: false },
};

describe('email alert send window (MED-BUG-04)', () => {
  it('evaluates the clock in America/Chicago, not UTC', () => {
    // 2026-06-03 (Wednesday) 14:30Z is 09:30 CDT.
    const clock = localClock(new Date('2026-06-03T14:30:00Z'));
    expect(clock.minuteOfDay).toBe(9 * 60 + 30);
    expect(clock.dayOfWeek).toBe(3);
  });

  it('does not send a recurring alert outside startTime / endTime', () => {
    // 03:00 CDT on a Wednesday.
    const night = localClock(new Date('2026-06-03T08:00:00Z'));
    expect(isWithinRecurringSendWindow(recurring, night)).toBe(false);
    const morning = localClock(new Date('2026-06-03T15:00:00Z'));
    expect(isWithinRecurringSendWindow(recurring, morning)).toBe(true);
  });

  it('does not send a recurring alert on an unselected day', () => {
    // Saturday 2026-06-06, 10:00 CDT.
    const saturday = localClock(new Date('2026-06-06T15:00:00Z'));
    expect(isWithinRecurringSendWindow(recurring, saturday)).toBe(false);
  });

  it('does not send during quiet hours', () => {
    const config: EmailAlertFrequencyConfig = {
      ...recurring,
      quietHours: { enabled: true, startTime: '12:00', endTime: '13:00' },
    };
    // 12:30 CDT on a Wednesday.
    const lunch = localClock(new Date('2026-06-03T17:30:00Z'));
    expect(isWithinRecurringSendWindow(config, lunch)).toBe(false);
  });

  it('runs a scheduled alert at its local time, honouring quiet hours', () => {
    const config: EmailAlertFrequencyConfig = {
      timeOfDay: '08:00',
      repeatType: 'daily',
    };
    // 08:00 CDT is 13:00Z.
    expect(
      isScheduledAlertDue(config, localClock(new Date('2026-06-03T13:00:00Z'))),
    ).toBe(true);
    expect(
      isScheduledAlertDue(config, localClock(new Date('2026-06-03T08:00:00Z'))),
    ).toBe(false);
    expect(
      isScheduledAlertDue(
        {
          ...config,
          quietHours: { enabled: true, startTime: '07:00', endTime: '09:00' },
        },
        localClock(new Date('2026-06-03T13:00:00Z')),
      ),
    ).toBe(false);
  });
});

type LowHoursHarness = {
  checkAndTriggerLowHoursAlert: EmailAlertService['checkAndTriggerLowHoursAlert'];
  patientRepository: { findOne: jest.Mock };
  emailAlertRepository: { find: jest.Mock };
  dataSource: { query: jest.Mock };
  sendLowHoursAlert: jest.Mock;
};

describe('low-hours email (MED-BUG-05)', () => {
  function build(claimResults: unknown[][]) {
    const service = Object.create(
      EmailAlertService.prototype,
    ) as unknown as LowHoursHarness;
    service.patientRepository = {
      findOne: jest.fn().mockResolvedValue({
        id: 'patient-1',
        orgId: 'org-1',
        firstName: 'Ada',
        lastName: 'L',
        availableHours: 3,
      }),
    };
    service.emailAlertRepository = {
      find: jest
        .fn()
        .mockResolvedValue([{ id: 'alert-1', lowHoursThreshold: 5 }]),
    };
    const query = jest.fn();
    for (const result of claimResults) query.mockResolvedValueOnce(result);
    service.dataSource = { query };
    service.sendLowHoursAlert = jest.fn().mockResolvedValue(undefined);
    return service;
  }

  it('sends once per client, threshold and month, not on every clock-out', async () => {
    const service = build([[{ id: 'send-1' }], []]);

    await service.checkAndTriggerLowHoursAlert('patient-1');
    await service.checkAndTriggerLowHoursAlert('patient-1');

    expect(service.sendLowHoursAlert).toHaveBeenCalledTimes(1);
    const [sql, params] = service.dataSource.query.mock.calls[0] as [
      string,
      unknown[],
    ];
    expect(sql).toContain('ON CONFLICT');
    expect(params).toEqual([
      'alert-1',
      'patient-1',
      expect.stringMatching(/^\d{4}-\d{2}$/),
      '5',
    ]);
  });
});
