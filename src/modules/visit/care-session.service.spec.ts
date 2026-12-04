import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import {
  CareSessionService,
  resolveIntervalBoundary,
} from './care-session.service';
import { CareSession, CareSessionStatus } from './entities/care-session.entity';
import {
  CareStaffingInterval,
  StaffingRatio,
} from './entities/care-staffing-interval.entity';
import {
  TwoToOneConfirmation,
  ConfirmationResponse,
  ConfirmationRole,
} from './entities/two-to-one-confirmation.entity';
import { Visit } from './entities/visit.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { NotificationService } from '@modules/notification/notification.service';
import { ActionItemService } from '@modules/action-item/action-item.service';
import { SHIFT_STATUS } from '@common/constants';

describe('CareSessionService', () => {
  let service: CareSessionService;
  let mockSessionRepo: Record<string, jest.Mock>;
  let mockIntervalRepo: Record<string, jest.Mock>;
  let mockConfirmationRepo: Record<string, jest.Mock>;
  let mockVisitRepo: Record<string, jest.Mock>;
  let mockPatientRepo: Record<string, jest.Mock>;
  let mockNotificationService: Record<string, jest.Mock>;
  let mockActionItemService: Record<string, jest.Mock>;
  let mockDataSource: Record<string, jest.Mock>;

  beforeEach(async () => {
    mockSessionRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
      create: jest.fn((data: Partial<CareSession>) => data),
    };
    mockIntervalRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
      create: jest.fn((data: Partial<CareStaffingInterval>) => data),
    };
    mockConfirmationRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
      find: jest.fn(),
      create: jest.fn((data: Partial<TwoToOneConfirmation>) => data),
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      }),
    };
    mockVisitRepo = { findOne: jest.fn() };
    mockPatientRepo = { findOne: jest.fn() };
    mockNotificationService = {
      saveAndEmitNotification: jest.fn().mockResolvedValue(undefined),
    };
    mockActionItemService = {
      createAlertIfNotExists: jest.fn().mockResolvedValue(undefined),
    };
    mockDataSource = { transaction: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CareSessionService,
        { provide: getRepositoryToken(CareSession), useValue: mockSessionRepo },
        {
          provide: getRepositoryToken(CareStaffingInterval),
          useValue: mockIntervalRepo,
        },
        {
          provide: getRepositoryToken(TwoToOneConfirmation),
          useValue: mockConfirmationRepo,
        },
        { provide: getRepositoryToken(Visit), useValue: mockVisitRepo },
        { provide: getRepositoryToken(Patient), useValue: mockPatientRepo },
        { provide: DataSource, useValue: mockDataSource },
        { provide: NotificationService, useValue: mockNotificationService },
        { provide: ActionItemService, useValue: mockActionItemService },
      ],
    }).compile();

    service = module.get<CareSessionService>(CareSessionService);
  });

  describe('onVisitBecameRunning', () => {
    it('creates a new session and 1-to-1 interval for the first DSP', async () => {
      const managerMocks = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((_: unknown, data: Record<string, unknown>) => ({
          id: 'session-1',
          ...data,
        })),
        save: jest.fn((_: unknown, data: unknown) => data),
        update: jest.fn(),
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([]),
        }),
      };
      const manager = managerMocks as unknown as EntityManager;

      const visit = {
        id: 'visit-1',
        dspId: 'dsp-1',
        clientId: 'client-1',
        status: SHIFT_STATUS.RUNNING,
      } as Visit;

      await service.onVisitBecameRunning(manager, visit, 'org-1');

      expect(managerMocks.create).toHaveBeenCalledWith(
        CareSession,
        expect.objectContaining({
          orgId: 'org-1',
          clientId: 'client-1',
          status: CareSessionStatus.OPEN,
        }),
      );
      expect(managerMocks.save).toHaveBeenCalledTimes(2);
    });

    it('joins existing session and transitions to 2-to-1 for second DSP', async () => {
      const existingSession = {
        id: 'session-1',
        orgId: 'org-1',
        clientId: 'client-1',
        status: CareSessionStatus.OPEN,
      };

      const existingVisit = {
        id: 'visit-1',
        dspId: 'dsp-1',
        clientId: 'client-1',
        status: SHIFT_STATUS.RUNNING,
      };

      const managerMocks = {
        findOne: jest.fn().mockResolvedValue(existingSession),
        create: jest.fn((_: unknown, data: Record<string, unknown>) => ({
          id: 'new-id',
          ...data,
        })),
        save: jest.fn((_: unknown, data: unknown) => data),
        update: jest.fn(),
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([existingVisit]),
          update: jest.fn().mockReturnThis(),
          set: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({}),
        }),
      };
      const manager = managerMocks as unknown as EntityManager;

      const incomingVisit = {
        id: 'visit-2',
        dspId: 'dsp-2',
        clientId: 'client-1',
        status: SHIFT_STATUS.RUNNING,
      } as Visit;

      await service.onVisitBecameRunning(manager, incomingVisit, 'org-1');

      expect(managerMocks.update).toHaveBeenCalledWith(Visit, 'visit-2', {
        careSessionId: 'session-1',
      });
      expect(
        mockNotificationService.saveAndEmitNotification,
      ).toHaveBeenCalledTimes(2);
    });

    it('does not start 2-to-1 when the only other running visit is the same DSP', async () => {
      const existingSession = {
        id: 'session-1',
        orgId: 'org-1',
        clientId: 'client-1',
        status: CareSessionStatus.OPEN,
      };
      const managerMocks = {
        findOne: jest.fn().mockResolvedValue(existingSession),
        create: jest.fn((_: unknown, data: Record<string, unknown>) => data),
        save: jest.fn((_: unknown, data: unknown) => data),
        update: jest.fn(),
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getMany: jest
            .fn()
            .mockResolvedValue([
              { id: 'visit-1', dspId: 'dsp-1', clientId: 'client-1' },
            ]),
          update: jest.fn().mockReturnThis(),
          set: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({}),
        }),
      };

      await service.onVisitBecameRunning(
        managerMocks as unknown as EntityManager,
        { id: 'visit-2', dspId: 'dsp-1', clientId: 'client-1' } as Visit,
        'org-1',
      );

      expect(managerMocks.update).toHaveBeenCalledWith(Visit, 'visit-2', {
        careSessionId: 'session-1',
      });
      expect(managerMocks.create).not.toHaveBeenCalledWith(
        CareStaffingInterval,
        expect.anything(),
      );
      expect(managerMocks.create).not.toHaveBeenCalledWith(
        TwoToOneConfirmation,
        expect.anything(),
      );
      expect(
        mockNotificationService.saveAndEmitNotification,
      ).not.toHaveBeenCalled();
    });

    it('counts each distinct DSP once when an existing DSP has duplicate running visits', async () => {
      const existingSession = {
        id: 'session-1',
        orgId: 'org-1',
        clientId: 'client-1',
        status: CareSessionStatus.OPEN,
      };
      const managerMocks = {
        findOne: jest.fn().mockResolvedValue(existingSession),
        create: jest.fn((_: unknown, data: Record<string, unknown>) => data),
        save: jest.fn((_: unknown, data: unknown) => data),
        update: jest.fn(),
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([
            { id: 'visit-1', dspId: 'dsp-1' },
            { id: 'visit-1b', dspId: 'dsp-1' },
          ]),
          update: jest.fn().mockReturnThis(),
          set: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({}),
        }),
      };

      await service.onVisitBecameRunning(
        managerMocks as unknown as EntityManager,
        { id: 'visit-2', dspId: 'dsp-2', clientId: 'client-1' } as Visit,
        'org-1',
      );

      expect(managerMocks.create).toHaveBeenCalledWith(
        CareStaffingInterval,
        expect.objectContaining({ ratio: StaffingRatio.TWO_TO_ONE }),
      );
      expect(
        managerMocks.create.mock.calls.filter(
          ([entity]) => entity === TwoToOneConfirmation,
        ),
      ).toHaveLength(2);
    });
  });

  it('tracks a third DSP as 3:1 and asks all three DSPs to confirm', async () => {
    const session = { id: 'session-1', clientId: 'client-1', orgId: 'org-1' };
    const query = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([
        { id: 'visit-1', dspId: 'dsp-1' },
        { id: 'visit-2', dspId: 'dsp-2' },
      ]),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      execute: jest.fn(),
    };
    const manager = {
      findOne: jest.fn().mockResolvedValue(session),
      createQueryBuilder: jest.fn().mockReturnValue(query),
      create: jest.fn((_: unknown, data: unknown) => data),
      save: jest.fn(),
      update: jest.fn(),
    };
    await service.onVisitBecameRunning(
      manager as unknown as EntityManager,
      { id: 'visit-3', dspId: 'dsp-3', clientId: 'client-1' } as Visit,
      'org-1',
    );
    expect(manager.create).toHaveBeenCalledWith(
      CareStaffingInterval,
      expect.objectContaining({ ratio: StaffingRatio.THREE_TO_ONE }),
    );
    expect(
      manager.create.mock.calls.filter(
        ([entity]) => entity === TwoToOneConfirmation,
      ),
    ).toHaveLength(3);
    expect(
      mockNotificationService.saveAndEmitNotification,
    ).toHaveBeenCalledTimes(3);
  });

  it('returns to 2:1 when one of three DSPs leaves', async () => {
    const query = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(2),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      execute: jest.fn(),
    };
    const manager = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(query),
      create: jest.fn((_: unknown, data: unknown) => data),
      save: jest.fn(),
      update: jest.fn(),
    };
    await service.onVisitEnded(
      manager as unknown as EntityManager,
      {
        id: 'visit-3',
        clientId: 'client-1',
        careSessionId: 'session-1',
      } as Visit,
      'org-1',
    );
    expect(manager.create).toHaveBeenCalledWith(
      CareStaffingInterval,
      expect.objectContaining({ ratio: StaffingRatio.TWO_TO_ONE }),
    );
    expect(manager.update).not.toHaveBeenCalledWith(
      CareSession,
      'session-1',
      expect.anything(),
    );
  });

  it('stays 3:1 when a queued DSP was promoted before the leaver is recorded', async () => {
    const query = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(3),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      execute: jest.fn(),
    };
    const manager = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(query),
      create: jest.fn((_: unknown, data: unknown) => data),
      save: jest.fn(),
      update: jest.fn(),
    };
    await service.onVisitEnded(
      manager as unknown as EntityManager,
      {
        id: 'visit-1',
        clientId: 'client-1',
        careSessionId: 'session-1',
      } as Visit,
      'org-1',
    );
    expect(manager.create).toHaveBeenCalledWith(
      CareStaffingInterval,
      expect.objectContaining({ ratio: StaffingRatio.THREE_TO_ONE }),
    );
  });

  it('returns the current 3:1 staffing ratio with a pending prompt', async () => {
    mockConfirmationRepo.findOne.mockResolvedValue({
      id: 'confirmation',
      careSessionId: 'session-1',
    });
    mockIntervalRepo.findOne.mockResolvedValue({
      ratio: StaffingRatio.THREE_TO_ONE,
    });
    expect(await service.getMyPendingConfirmation('dsp-3')).toEqual(
      expect.objectContaining({ staffingRatio: StaffingRatio.THREE_TO_ONE }),
    );
  });

  describe('onVisitEnded', () => {
    const buildManager = (
      otherRunning: number,
      openInterval: Partial<CareStaffingInterval> | null,
    ) => {
      const query = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(otherRunning),
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({}),
      };
      const manager = {
        findOne: jest.fn((entity: unknown) =>
          Promise.resolve(entity === CareStaffingInterval ? openInterval : null),
        ),
        createQueryBuilder: jest.fn().mockReturnValue(query),
        update: jest.fn(),
        create: jest.fn((_: unknown, data: unknown) => data),
        save: jest.fn((_: unknown, data: unknown) => data),
      };
      return { manager, query };
    };

    it('MED-BUG-09: closes the 2:1 interval at clock-out, not at form submit', async () => {
      const clockOut = new Date(Date.now() - 45 * 60_000);
      const { manager, query } = buildManager(1, {
        id: 'interval-2to1',
        ratio: StaffingRatio.TWO_TO_ONE,
        startedAt: new Date(Date.now() - 3 * 60 * 60_000),
        endedAt: null,
      });

      await service.onVisitEnded(
        manager as unknown as EntityManager,
        {
          id: 'visit-1',
          clientId: 'client-1',
          careSessionId: 'session-1',
          endedAt: clockOut,
        } as Visit,
        'org-1',
      );

      expect(query.set).toHaveBeenCalledWith({ endedAt: clockOut });
      expect(manager.create).toHaveBeenCalledWith(
        CareStaffingInterval,
        expect.objectContaining({
          ratio: StaffingRatio.ONE_TO_ONE,
          startedAt: clockOut,
        }),
      );
    });

    it('MED-BUG-09: an explicit clock-out time wins over the loaded visit', async () => {
      const clockOut = new Date(Date.now() - 20 * 60_000);
      const { manager, query } = buildManager(0, {
        id: 'interval-1',
        ratio: StaffingRatio.TWO_TO_ONE,
        startedAt: new Date(Date.now() - 2 * 60 * 60_000),
        endedAt: null,
      });

      await service.onVisitEnded(
        manager as unknown as EntityManager,
        {
          id: 'visit-1',
          clientId: 'client-1',
          careSessionId: 'session-1',
        } as Visit,
        'org-1',
        clockOut,
      );

      expect(query.set).toHaveBeenCalledWith({ endedAt: clockOut });
      expect(manager.update).toHaveBeenCalledWith(
        CareSession,
        'session-1',
        expect.objectContaining({
          status: CareSessionStatus.CLOSED,
          endedAt: clockOut,
        }),
      );
    });

    it('MED-BUG-09: leaves an interval opened after the clock-out untouched', async () => {
      const clockOut = new Date(Date.now() - 60 * 60_000);
      const { manager, query } = buildManager(2, {
        id: 'interval-later',
        ratio: StaffingRatio.TWO_TO_ONE,
        startedAt: new Date(Date.now() - 30 * 60_000),
        endedAt: null,
      });

      await service.onVisitEnded(
        manager as unknown as EntityManager,
        {
          id: 'visit-1',
          clientId: 'client-1',
          careSessionId: 'session-1',
          endedAt: clockOut,
        } as Visit,
        'org-1',
      );

      expect(query.execute).not.toHaveBeenCalled();
      expect(manager.create).not.toHaveBeenCalled();
    });

    it('MED-BUG-09: a future clock-out time falls back to now', () => {
      const now = new Date('2026-06-01T12:00:00Z');
      expect(
        resolveIntervalBoundary(new Date('2026-06-01T13:00:00Z'), now),
      ).toBe(now);
      expect(resolveIntervalBoundary(null, now)).toBe(now);
      expect(resolveIntervalBoundary('not-a-date', now)).toBe(now);
      expect(
        resolveIntervalBoundary('2026-06-01T11:00:00Z', now).toISOString(),
      ).toBe('2026-06-01T11:00:00.000Z');
    });
    it('closes session when last DSP leaves', async () => {
      const managerMocks = {
        findOne: jest.fn(),
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getCount: jest.fn().mockResolvedValue(0),
          update: jest.fn().mockReturnThis(),
          set: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({}),
        }),
        update: jest.fn(),
        create: jest.fn((_: unknown, data: unknown) => data),
        save: jest.fn(),
      };
      const manager = managerMocks as unknown as EntityManager;

      const visit = {
        id: 'visit-1',
        dspId: 'dsp-1',
        clientId: 'client-1',
        careSessionId: 'session-1',
        status: SHIFT_STATUS.COMPLETED,
      } as Visit;

      await service.onVisitEnded(manager, visit, 'org-1');

      expect(managerMocks.update).toHaveBeenCalledWith(
        CareSession,
        'session-1',
        expect.objectContaining({ status: CareSessionStatus.CLOSED }),
      );
    });

    it('transitions to 1-to-1 when one DSP remains', async () => {
      const managerMocks = {
        findOne: jest.fn(),
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getCount: jest.fn().mockResolvedValue(1),
          update: jest.fn().mockReturnThis(),
          set: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({}),
        }),
        update: jest.fn(),
        create: jest.fn((_: unknown, data: unknown) => data),
        save: jest.fn((_: unknown, data: unknown) => data),
      };
      const manager = managerMocks as unknown as EntityManager;

      const visit = {
        id: 'visit-1',
        dspId: 'dsp-1',
        clientId: 'client-1',
        careSessionId: 'session-1',
        status: SHIFT_STATUS.COMPLETED,
      } as Visit;

      await service.onVisitEnded(manager, visit, 'org-1');

      expect(managerMocks.create).toHaveBeenCalledWith(
        CareStaffingInterval,
        expect.objectContaining({ ratio: StaffingRatio.ONE_TO_ONE }),
      );
    });
  });

  describe('respondToConfirmation', () => {
    it('marks confirmation as CONFIRMED', async () => {
      const confirmation = {
        id: 'confirm-1',
        dspId: 'dsp-1',
        response: ConfirmationResponse.PENDING,
        careSessionId: 'session-1',
        role: ConfirmationRole.EXISTING_DSP,
      };
      mockConfirmationRepo.findOne.mockResolvedValue(confirmation);
      mockConfirmationRepo.save.mockImplementation(
        (c: TwoToOneConfirmation) => c,
      );

      const result = await service.respondToConfirmation(
        'confirm-1',
        'dsp-1',
        ConfirmationResponse.CONFIRMED,
      );

      expect(result.response).toBe(ConfirmationResponse.CONFIRMED);
      expect(result.respondedAt).toBeDefined();
    });

    it('escalates on DENIED response', async () => {
      const confirmation = {
        id: 'confirm-1',
        dspId: 'dsp-2',
        response: ConfirmationResponse.PENDING,
        careSessionId: 'session-1',
        role: ConfirmationRole.INCOMING_DSP,
        visitId: 'visit-2',
        escalatedToAdmin: false,
      };
      mockConfirmationRepo.findOne.mockResolvedValue(confirmation);
      mockConfirmationRepo.save.mockImplementation(
        (c: TwoToOneConfirmation) => c,
      );
      mockSessionRepo.findOne.mockResolvedValue({
        id: 'session-1',
        orgId: 'org-1',
        clientId: 'client-1',
        visits: [
          {
            id: 'visit-1',
            dspId: 'dsp-1',
            dsp: { firstName: 'Alex', lastName: '' },
            status: SHIFT_STATUS.RUNNING,
          },
          {
            id: 'visit-2',
            dspId: 'dsp-2',
            dsp: { firstName: 'Riley', lastName: '' },
            status: SHIFT_STATUS.RUNNING,
          },
        ],
      });
      mockPatientRepo.findOne.mockResolvedValue({
        firstName: 'Ben',
        lastName: '',
      });

      await service.respondToConfirmation(
        'confirm-1',
        'dsp-2',
        ConfirmationResponse.DENIED,
      );

      expect(
        mockNotificationService.saveAndEmitNotification,
      ).toHaveBeenCalledWith(
        'dsp-1',
        expect.objectContaining({
          title: 'Still Clocked In',
        }),
      );
      expect(mockActionItemService.createAlertIfNotExists).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '2-1 discrepancy. Please see attached.',
        }),
      );
    });
  });

  describe('sweepExpiredConfirmations', () => {
    it('marks expired pending confirmations as TIMED_OUT', async () => {
      const expired = {
        id: 'confirm-1',
        dspId: 'dsp-1',
        response: ConfirmationResponse.PENDING,
        careSessionId: 'session-1',
        visitId: 'visit-1',
        role: ConfirmationRole.EXISTING_DSP,
        escalatedToAdmin: false,
      };
      mockConfirmationRepo.createQueryBuilder.mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([expired]),
      });
      mockConfirmationRepo.save.mockImplementation(
        (c: TwoToOneConfirmation) => c,
      );
      mockSessionRepo.findOne.mockResolvedValue({
        id: 'session-1',
        orgId: 'org-1',
        clientId: 'client-1',
        visits: [
          {
            id: 'visit-1',
            dspId: 'dsp-1',
            dsp: { firstName: 'Alex', lastName: '' },
            status: SHIFT_STATUS.RUNNING,
          },
        ],
      });

      await service.sweepExpiredConfirmations();

      expect(expired.response).toBe(ConfirmationResponse.TIMED_OUT);
      expect(mockActionItemService.createAlertIfNotExists).toHaveBeenCalled();
    });
  });
});
