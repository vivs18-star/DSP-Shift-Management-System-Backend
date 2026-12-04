import { SHIFT_STATUS } from '@common/constants';
import { ShiftScheduleMaterializerService } from './shift-schedule-materializer.service';
import { ShiftScheduleService } from './shift-schedule.service';
import { SHIFT_SCHEDULE_STATUS } from './shift-schedule.types';

function isoDate(offsetDays: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildQueryBuilder() {
  const qb: Record<string, jest.Mock> = {};
  for (const method of ['update', 'set', 'where', 'andWhere']) {
    qb[method] = jest.fn().mockReturnValue(qb);
  }
  qb.execute = jest.fn().mockResolvedValue({ affected: 0 });
  return qb;
}

function buildMaterializer(opts: {
  startTime: string;
  endTime: string;
  excludeByDsp: Record<string, string[]>;
}) {
  const schedule = {
    id: 'schedule-1',
    orgId: 'org-1',
    clientId: 'client-1',
    status: SHIFT_SCHEDULE_STATUS.ACTIVE,
    startTime: opts.startTime,
    endTime: opts.endTime,
    serviceType: null,
    notes: null,
    createdBy: 'admin-1',
    recurrence: {
      frequency: 'DAILY',
      interval: 1,
      startDate: isoDate(0),
      endDate: isoDate(2),
    },
    slots: [
      { dspId: 'dsp-1', slotOrder: 1 },
      { dspId: 'dsp-2', slotOrder: 2 },
    ],
  };
  const created: any[] = [];
  const queryBuilders: Array<ReturnType<typeof buildQueryBuilder>> = [];
  const visitRepo = {
    findOne: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockResolvedValue([]),
    create: jest.fn((row) => row),
    save: jest.fn((row) => {
      created.push(row);
      return Promise.resolve(row);
    }),
    update: jest.fn().mockResolvedValue({}),
    createQueryBuilder: jest.fn(() => {
      const qb = buildQueryBuilder();
      queryBuilders.push(qb);
      return qb;
    }),
  };
  const dspAvailabilityService = {
    getActiveAvailabilityForDsp: jest.fn((_orgId: string, dspId: string) =>
      Promise.resolve({
        excludeDates: (opts.excludeByDsp[dspId] ?? []).map((excludeDate) => ({
          excludeDate,
        })),
      }),
    ),
  };
  const service = new ShiftScheduleMaterializerService(
    { findOne: jest.fn().mockResolvedValue(schedule) } as any,
    { find: jest.fn().mockResolvedValue([]) } as any,
    { find: jest.fn().mockResolvedValue([]) } as any,
    visitRepo as any,
    dspAvailabilityService as any,
  );
  return { service, created, queryBuilders };
}

describe('ShiftScheduleMaterializerService', () => {
  it("MED-BUG-11: one DSP's day off does not skip the other DSP's 2:1 visit", async () => {
    const dayOff = isoDate(1);
    const { service, created, queryBuilders } = buildMaterializer({
      startTime: '08:00',
      endTime: '16:00',
      excludeByDsp: { 'dsp-2': [dayOff] },
    });

    await service.materialize('schedule-1', { throughRecurrenceEnd: true });

    const onDayOff = created.filter((v) => v.occurrenceDate === dayOff);
    expect(onDayOff.map((v) => v.dspId)).toEqual(['dsp-1']);
    // Every other day has both slots.
    expect(created).toHaveLength(5);
    // DSP 2's slot on that day is cancelled if it was generated earlier.
    const slotCancel = queryBuilders.find((qb) =>
      qb.andWhere.mock.calls.some(
        ([sql, params]) =>
          sql === 'schedule_slot_order = :slotOrder' &&
          params?.slotOrder === 2,
      ),
    );
    expect(slotCancel).toBeDefined();
    expect(slotCancel!.set).toHaveBeenCalledWith({
      status: SHIFT_STATUS.CANCELLED,
    });
  });

  it('MED-BUG-01: generates overnight visits that end the next day', async () => {
    const { service, created } = buildMaterializer({
      startTime: '22:00',
      endTime: '06:00',
      excludeByDsp: {},
    });

    await service.materialize('schedule-1', { throughRecurrenceEnd: true });

    expect(created.length).toBeGreaterThan(0);
    for (const visit of created) {
      const start: Date = visit.scheduledStartAt;
      const end: Date = visit.scheduledEndAt;
      expect(end.getTime()).toBeGreaterThan(start.getTime());
      expect(start.getHours()).toBe(22);
      expect(end.getHours()).toBe(6);
    }
  });
});

describe('ShiftScheduleService', () => {
  function buildService() {
    const schedule = {
      id: 'schedule-1',
      orgId: 'org-1',
      clientId: 'client-1',
      startTime: '08:00',
      endTime: '16:00',
      recurrence: {
        frequency: 'DAILY',
        interval: 1,
        startDate: isoDate(0),
        endDate: isoDate(7),
      },
      slots: [{ dspId: 'dsp-1', slotOrder: 1 }],
    };
    const scheduleRepo = {
      findOne: jest.fn().mockResolvedValue(schedule),
      update: jest.fn().mockResolvedValue({}),
    };
    const materializer = {
      cancelFutureScheduled: jest.fn().mockResolvedValue(undefined),
      materialize: jest.fn().mockResolvedValue({}),
    };
    const service = new ShiftScheduleService(
      scheduleRepo as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findOne: jest.fn().mockResolvedValue(null) } as any,
      materializer as any,
      { validateScheduleForDsp: jest.fn() } as any,
    );
    return { service, scheduleRepo, materializer };
  }

  const user = { id: 'admin-1', org_id: 'org-1' } as any;

  it('MED-BUG-02: pausing a schedule cancels its future scheduled visits', async () => {
    const { service, scheduleRepo, materializer } = buildService();

    await service.pause('schedule-1', user);

    expect(scheduleRepo.update).toHaveBeenCalledWith('schedule-1', {
      status: SHIFT_SCHEDULE_STATUS.PAUSED,
    });
    expect(materializer.cancelFutureScheduled).toHaveBeenCalledWith(
      'schedule-1',
    );
  });

  it('MED-BUG-01: a partial update that makes start equal end is rejected', async () => {
    const { service, scheduleRepo } = buildService();

    await expect(
      service.update('schedule-1', { endTime: '08:00' }, user),
    ).rejects.toThrow(/endTime must differ from startTime/);
    expect(scheduleRepo.update).not.toHaveBeenCalled();
  });

  it('MED-BUG-01: an overnight update (end before start) is accepted', async () => {
    const { service, scheduleRepo } = buildService();

    await service.update('schedule-1', { startTime: '22:00' }, user);

    expect(scheduleRepo.update).toHaveBeenCalledWith(
      'schedule-1',
      expect.objectContaining({ startTime: '22:00' }),
    );
  });
});
