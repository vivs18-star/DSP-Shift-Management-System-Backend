import { ActionItemService } from './action-item.service';
import {
  ActionItemStatus,
  ActionItemType,
  AlertType,
} from './entities/action-item.entity';
import { INCOMPLETE_SHIFT_ESCALATION_TYPE } from './constants/escalation.constants';
import { GeofenceDistanceUnit } from '@common/constants/clock-out-reminder.constants';
import { SHIFT_STATUS } from '@common/constants';

describe('ActionItemService — shift documentation alerts', () => {
  let service: ActionItemService;
  let actionItemRepo: {
    findOne: jest.Mock;
    find: jest.Mock;
    insert: jest.Mock;
    update: jest.Mock;
  };
  let visitRepo: { findOne: jest.Mock };

  beforeEach(() => {
    actionItemRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      insert: jest.fn(),
      update: jest.fn(),
    };
    visitRepo = { findOne: jest.fn() };

    service = new ActionItemService(
      actionItemRepo as never,
      {} as never,
      visitRepo as never,
      {} as never,
      {} as never,
      { saveAndEmitNotification: jest.fn() } as never,
      {
        translateMany: jest.fn(),
        resolveViewerLanguage: jest.fn().mockReturnValue('en'),
        cacheKey: jest.fn(),
      } as never,
      { emit: jest.fn() } as never,
      { query: jest.fn() } as never,
    );
  });

  it('createShiftDocumentationIncompleteAlerts inserts when no open alert exists', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'v1',
      orgId: 'o1',
      dspId: 'd1',
      clientId: 'c1',
    });
    actionItemRepo.findOne.mockResolvedValue(null);
    await service.createShiftDocumentationIncompleteAlerts('v1');
    expect(actionItemRepo.insert).toHaveBeenCalledTimes(1);
    expect(actionItemRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        alertType: AlertType.SHIFT_DOCUMENTATION_INCOMPLETE,
        visitId: 'v1',
        dspId: 'd1',
        clientId: 'c1',
        status: ActionItemStatus.PENDING,
      }),
    );
  });

  it('createShiftDocumentationIncompleteAlerts is idempotent when open alert exists', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'v1',
      orgId: 'o1',
      dspId: 'd1',
      clientId: 'c1',
    });
    actionItemRepo.findOne.mockResolvedValue({ id: 'a1' });
    await service.createShiftDocumentationIncompleteAlerts('v1');
    expect(actionItemRepo.insert).not.toHaveBeenCalled();
  });

  it('createShiftDocumentationIncompleteAlerts is idempotent when an acknowledged alert already exists', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'v1',
      orgId: 'o1',
      dspId: 'd1',
      clientId: 'c1',
    });
    actionItemRepo.findOne.mockResolvedValue({
      id: 'a1',
      status: ActionItemStatus.ACKNOWLEDGED,
    });
    await service.createShiftDocumentationIncompleteAlerts('v1');
    expect(actionItemRepo.insert).not.toHaveBeenCalled();
  });

  it('createShiftDocumentationIncompleteAlerts swallows unique-constraint races', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'v1',
      orgId: 'o1',
      dspId: 'd1',
      clientId: 'c1',
    });
    actionItemRepo.findOne.mockResolvedValue(null);
    actionItemRepo.insert.mockRejectedValue({
      driverError: { code: '23505' },
    });
    await expect(
      service.createShiftDocumentationIncompleteAlerts('v1'),
    ).resolves.toBeUndefined();
  });

  it('resolveShiftDocumentationIncompleteAlerts marks open alerts acknowledged', async () => {
    actionItemRepo.find.mockResolvedValue([{ id: 'a1' }, { id: 'a2' }]);
    await service.resolveShiftDocumentationIncompleteAlerts('v1');
    expect(actionItemRepo.update).toHaveBeenCalledTimes(1);
    expect(actionItemRepo.update).toHaveBeenCalledWith(
      { id: expect.anything() },
      expect.objectContaining({ status: ActionItemStatus.ACKNOWLEDGED }),
    );
  });

  it('resolveShiftDocumentationIncompleteAlerts is idempotent when no open alerts', async () => {
    actionItemRepo.find.mockResolvedValue([]);
    await service.resolveShiftDocumentationIncompleteAlerts('v1');
    expect(actionItemRepo.update).not.toHaveBeenCalled();
  });

  it('createLongShiftClockOutAlert inserts when no open alert exists', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'v1',
      orgId: 'o1',
      dspId: 'd1',
      clientId: 'c1',
      status: 'RUNNING',
      endedAt: null,
      startedAt: new Date(Date.now() - 18 * 3_600_000),
    });
    actionItemRepo.findOne.mockResolvedValue(null);
    await service.createLongShiftClockOutAlert('v1');
    expect(actionItemRepo.insert).toHaveBeenCalledTimes(1);
    expect(actionItemRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        alertType: AlertType.LONG_SHIFT_CLOCK_OUT,
        visitId: 'v1',
        dspId: 'd1',
        clientId: 'c1',
        status: ActionItemStatus.PENDING,
      }),
    );
  });

  it('createLongShiftClockOutAlert is idempotent when open alert exists', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'v1',
      orgId: 'o1',
      dspId: 'd1',
      clientId: 'c1',
      status: 'RUNNING',
      endedAt: null,
      startedAt: new Date(),
    });
    actionItemRepo.findOne.mockResolvedValue({ id: 'a1' });
    await service.createLongShiftClockOutAlert('v1');
    expect(actionItemRepo.insert).not.toHaveBeenCalled();
  });

  it('createLongShiftClockOutAlert is idempotent when an acknowledged alert already exists', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'v1',
      orgId: 'o1',
      dspId: 'd1',
      clientId: 'c1',
      status: 'RUNNING',
      endedAt: null,
      startedAt: new Date(),
    });
    actionItemRepo.findOne.mockResolvedValue({
      id: 'a1',
      status: ActionItemStatus.ACKNOWLEDGED,
    });
    await service.createLongShiftClockOutAlert('v1');
    expect(actionItemRepo.insert).not.toHaveBeenCalled();
  });

  it('createLongShiftClockOutAlert skips visits that are no longer running', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'v1',
      orgId: 'o1',
      dspId: 'd1',
      clientId: 'c1',
      status: 'COMPLETED',
      endedAt: new Date(),
      startedAt: new Date(),
    });
    actionItemRepo.find.mockResolvedValue([]);
    await service.createLongShiftClockOutAlert('v1');
    expect(actionItemRepo.insert).not.toHaveBeenCalled();
  });

  it('createLongShiftClockOutAlert swallows unique-constraint races', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'v1',
      orgId: 'o1',
      dspId: 'd1',
      clientId: 'c1',
      status: 'RUNNING',
      endedAt: null,
      startedAt: new Date(Date.now() - 18 * 3_600_000),
    });
    actionItemRepo.findOne.mockResolvedValue(null);
    actionItemRepo.insert.mockRejectedValue({
      driverError: { code: '23505' },
    });
    await expect(
      service.createLongShiftClockOutAlert('v1'),
    ).resolves.toBeUndefined();
  });

  it('resolveLongShiftClockOutAlerts marks open alerts acknowledged', async () => {
    actionItemRepo.find.mockResolvedValue([{ id: 'a1' }]);
    await service.resolveLongShiftClockOutAlerts('v1');
    expect(actionItemRepo.update).toHaveBeenCalledTimes(1);
    expect(actionItemRepo.update).toHaveBeenCalledWith(
      { id: expect.anything() },
      expect.objectContaining({ status: ActionItemStatus.ACKNOWLEDGED }),
    );
  });

  it('resolveLongShiftClockOutAlerts is idempotent when no open alerts', async () => {
    actionItemRepo.find.mockResolvedValue([]);
    await service.resolveLongShiftClockOutAlerts('v1');
    expect(actionItemRepo.update).not.toHaveBeenCalled();
  });

  it('resolveIncompleteShiftEscalations acknowledges workflow escalation tasks', async () => {
    actionItemRepo.find.mockResolvedValue([
      {
        id: 'task-1',
        context: {
          dedupKey: 'v1:INCOMPLETE_SHIFT_ESCALATION',
          escalationType: INCOMPLETE_SHIFT_ESCALATION_TYPE,
        },
      },
      {
        id: 'task-2',
        context: { actionType: 'OTHER' },
      },
    ]);
    await service.resolveIncompleteShiftEscalations('v1', undefined, 'admin-1');
    expect(actionItemRepo.update).toHaveBeenCalledWith(
      { id: expect.anything() },
      expect.objectContaining({
        status: ActionItemStatus.ACKNOWLEDGED,
        acknowledgedBy: 'admin-1',
      }),
    );
  });
});

describe('ActionItemService — geofence suggestion alerts', () => {
  let service: ActionItemService;
  let actionItemRepo: {
    findOne: jest.Mock;
    find: jest.Mock;
    update: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let visitRepo: { find: jest.Mock; findOne: jest.Mock };
  let organizationRepo: { findOne: jest.Mock };
  let userRepo: { createQueryBuilder: jest.Mock };
  let notificationService: { saveAndEmitBulkNotifications: jest.Mock };
  let dataSource: { query: jest.Mock };

  const clusterVisits = [
    { id: 'v1', latitude: 40, longitude: -74, startedAt: new Date() },
    { id: 'v2', latitude: 40, longitude: -74, startedAt: new Date() },
    { id: 'v3', latitude: 40, longitude: -74, startedAt: new Date() },
  ];

  const baseVisit = {
    id: 'v3',
    orgId: 'o1',
    clientId: 'c1',
    dspId: 'd1',
    latitude: 40,
    longitude: -74,
    startedAt: new Date(),
    endedAt: null,
    status: SHIFT_STATUS.RUNNING,
    patient: {
      patientLatitude: 50,
      patientLongitude: -80,
    },
  };

  const orgSettings = {
    id: 'o1',
    geofenceTolerance: 1000,
    geofenceToleranceUnit: GeofenceDistanceUnit.FEET,
    geofenceSuggestionClockInCount: 3,
    geofenceSuggestionCycleStartedAt: null,
  };

  beforeEach(() => {
    actionItemRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      update: jest.fn(),
      createQueryBuilder: jest.fn(),
    };
    visitRepo = {
      find: jest.fn().mockResolvedValue(clusterVisits),
      findOne: jest.fn(),
    };
    organizationRepo = {
      findOne: jest.fn().mockResolvedValue(orgSettings),
    };
    dataSource = { query: jest.fn().mockResolvedValue([]) };
    userRepo = {
      createQueryBuilder: jest.fn().mockReturnValue({
        innerJoin: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        distinct: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([{ id: 'admin-1' }]),
      }),
    };
    notificationService = {
      saveAndEmitBulkNotifications: jest.fn().mockResolvedValue(undefined),
    };

    actionItemRepo.createQueryBuilder.mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({
        identifiers: [{ id: 'new-alert-id' }],
        raw: [{ id: 'new-alert-id' }],
      }),
    });

    service = new ActionItemService(
      actionItemRepo as never,
      {} as never,
      visitRepo as never,
      {} as never,
      organizationRepo as never,
      userRepo as never,
      notificationService as never,
      { dispatchForGeoFenceViolation: jest.fn() } as never,
      {
        translateMany: jest.fn(),
        resolveViewerLanguage: jest.fn().mockReturnValue('en'),
        cacheKey: jest.fn(),
      } as never,
      { emit: jest.fn() } as never,
      dataSource as never,
    );
  });

  it('creates an alert when clock-in count reaches the threshold', async () => {
    actionItemRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    await service.evaluateRepeatedClockInGeofenceSuggestion(baseVisit as never);

    expect(actionItemRepo.createQueryBuilder).toHaveBeenCalled();
    expect(notificationService.saveAndEmitBulkNotifications).toHaveBeenCalled();
  });

  it('does not re-notify when count exceeds threshold for the same threshold cycle', async () => {
    actionItemRepo.findOne
      .mockResolvedValueOnce({
        id: 'a1',
        status: ActionItemStatus.PENDING,
        context: { alertThreshold: 3, lastNotifiedClockInCount: 3 },
      })
      .mockResolvedValueOnce({
        id: 'a1',
        status: ActionItemStatus.PENDING,
        context: { alertThreshold: 3 },
      });

    visitRepo.find.mockResolvedValue([
      ...clusterVisits,
      { id: 'v4', latitude: 40, longitude: -74, startedAt: new Date() },
    ]);

    await service.evaluateRepeatedClockInGeofenceSuggestion({
      ...baseVisit,
      id: 'v4',
    } as never);

    expect(actionItemRepo.update).not.toHaveBeenCalled();
    expect(actionItemRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(
      notificationService.saveAndEmitBulkNotifications,
    ).not.toHaveBeenCalled();
  });

  it('re-alerts after SuperAdmin changes the threshold', async () => {
    organizationRepo.findOne.mockResolvedValue({
      ...orgSettings,
      geofenceSuggestionClockInCount: 5,
    });

    actionItemRepo.findOne
      .mockResolvedValueOnce({
        id: 'a1',
        status: ActionItemStatus.ACKNOWLEDGED,
        context: { alertThreshold: 3 },
      })
      .mockResolvedValueOnce(null);

    visitRepo.find.mockResolvedValue([
      ...clusterVisits,
      { id: 'v4', latitude: 40, longitude: -74, startedAt: new Date() },
      { id: 'v5', latitude: 40, longitude: -74, startedAt: new Date() },
    ]);

    await service.evaluateRepeatedClockInGeofenceSuggestion({
      ...baseVisit,
      id: 'v5',
    } as never);

    expect(actionItemRepo.update).toHaveBeenCalledWith(
      'a1',
      expect.objectContaining({
        status: ActionItemStatus.PENDING,
        context: expect.objectContaining({ alertThreshold: 5 }),
      }),
    );
    expect(notificationService.saveAndEmitBulkNotifications).toHaveBeenCalled();
    expect(actionItemRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('updates a pending alert when threshold changes mid-cycle', async () => {
    organizationRepo.findOne.mockResolvedValue({
      ...orgSettings,
      geofenceSuggestionClockInCount: 2,
    });

    actionItemRepo.findOne
      .mockResolvedValueOnce({
        id: 'a1',
        status: ActionItemStatus.PENDING,
        context: { alertThreshold: 3 },
      })
      .mockResolvedValueOnce({
        id: 'a1',
        status: ActionItemStatus.PENDING,
        context: { alertThreshold: 3 },
      });

    await service.evaluateRepeatedClockInGeofenceSuggestion(baseVisit as never);

    expect(actionItemRepo.update).toHaveBeenCalledWith(
      'a1',
      expect.objectContaining({
        type: ActionItemType.ALERT,
        context: expect.objectContaining({ alertThreshold: 2 }),
      }),
    );
    expect(notificationService.saveAndEmitBulkNotifications).toHaveBeenCalled();
    expect(actionItemRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('does not alert when only pre-cycle clock-ins exist after threshold is lowered', async () => {
    const cycleStartedAt = new Date('2026-08-25T15:30:00.000Z');

    organizationRepo.findOne.mockResolvedValue({
      ...orgSettings,
      geofenceSuggestionClockInCount: 2,
      geofenceSuggestionCycleStartedAt: cycleStartedAt,
    });

    actionItemRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    visitRepo.find.mockResolvedValue([
      {
        id: 'v-old-1',
        latitude: 40,
        longitude: -74,
        startedAt: new Date('2026-08-25T14:00:00.000Z'),
      },
      {
        id: 'v-old-2',
        latitude: 40,
        longitude: -74,
        startedAt: new Date('2026-08-25T14:30:00.000Z'),
      },
      {
        id: 'v-new-1',
        latitude: 40,
        longitude: -74,
        startedAt: new Date('2026-08-25T15:31:00.000Z'),
      },
    ]);

    await service.evaluateRepeatedClockInGeofenceSuggestion({
      ...baseVisit,
      id: 'v-new-1',
      startedAt: new Date('2026-08-25T15:31:00.000Z'),
    } as never);

    expect(actionItemRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(
      notificationService.saveAndEmitBulkNotifications,
    ).not.toHaveBeenCalled();
  });

  it('alerts when post-cycle clock-ins reach the lowered threshold', async () => {
    const cycleStartedAt = new Date('2026-08-25T15:30:00.000Z');

    organizationRepo.findOne.mockResolvedValue({
      ...orgSettings,
      geofenceSuggestionClockInCount: 2,
      geofenceSuggestionCycleStartedAt: cycleStartedAt,
    });

    actionItemRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    visitRepo.find.mockResolvedValue([
      {
        id: 'v-old-1',
        latitude: 40,
        longitude: -74,
        startedAt: new Date('2026-08-25T14:00:00.000Z'),
      },
      {
        id: 'v-new-1',
        latitude: 40,
        longitude: -74,
        startedAt: new Date('2026-08-25T15:31:00.000Z'),
      },
      {
        id: 'v-new-2',
        latitude: 40,
        longitude: -74,
        startedAt: new Date('2026-08-25T15:35:00.000Z'),
      },
    ]);

    await service.evaluateRepeatedClockInGeofenceSuggestion({
      ...baseVisit,
      id: 'v-new-2',
      startedAt: new Date('2026-08-25T15:35:00.000Z'),
    } as never);

    expect(actionItemRepo.createQueryBuilder).toHaveBeenCalled();
    expect(notificationService.saveAndEmitBulkNotifications).toHaveBeenCalled();
  });

  it('does not suggest a geofence when the cluster is inside a client safe zone', async () => {
    await service.evaluateRepeatedClockInGeofenceSuggestion({
      ...baseVisit,
      patient: {
        patientLatitude: 50,
        patientLongitude: -80,
        safeZones: [{ label: 'School', latitude: 40, longitude: -74 }],
      },
    } as never);

    expect(actionItemRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(
      notificationService.saveAndEmitBulkNotifications,
    ).not.toHaveBeenCalled();
  });

  it('resetGeofenceSuggestionThresholdCycle clears threshold cycle context', async () => {
    await service.resetGeofenceSuggestionThresholdCycle('o1');

    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining("context - 'alertThreshold'"),
      ['o1', AlertType.GEOFENCE_SUGGESTION],
    );
  });
});
