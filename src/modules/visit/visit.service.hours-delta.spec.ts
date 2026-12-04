import { SHIFT_STATUS } from '@common/constants';
import { VisitService } from './visit.service';

type HoursInternals = {
  rebalanceHoursAfterRetime: (
    visitId: string,
    actorUserId?: string,
  ) => Promise<number>;
  remove: (id: string, actorUserId?: string) => Promise<unknown>;
  applyBillableHoursDeductionIfEligible: jest.Mock;
  activateQueuedVisits: jest.Mock;
  visitRepository: {
    findOne: jest.Mock;
    update: jest.Mock;
    softDelete: jest.Mock;
  };
  visitBreakIntervalRepository: { find: jest.Mock };
  patientHoursService: {
    getNetDeductionForVisit: jest.Mock;
    refundClockInDeduction: jest.Mock;
    refundPoolDeductions: jest.Mock;
  };
  patientMilesService: {
    getNetDeductionForVisit: jest.Mock;
    refundMileageDeduction: jest.Mock;
  };
  careSessionService: { onVisitEnded: jest.Mock };
  dataSource: { transaction: jest.Mock };
  logger: { error: jest.Mock };
};

function buildService(): HoursInternals {
  const service = Object.create(
    VisitService.prototype,
  ) as unknown as HoursInternals;
  service.applyBillableHoursDeductionIfEligible = jest
    .fn()
    .mockResolvedValue(undefined);
  service.activateQueuedVisits = jest.fn().mockResolvedValue([]);
  service.visitRepository = {
    findOne: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
    softDelete: jest.fn().mockResolvedValue(undefined),
  };
  service.visitBreakIntervalRepository = {
    find: jest.fn().mockResolvedValue([]),
  };
  service.patientHoursService = {
    getNetDeductionForVisit: jest.fn().mockResolvedValue(0),
    refundClockInDeduction: jest.fn().mockResolvedValue(undefined),
    refundPoolDeductions: jest.fn().mockResolvedValue(undefined),
  };
  service.patientMilesService = {
    getNetDeductionForVisit: jest.fn().mockResolvedValue(0),
    refundMileageDeduction: jest.fn().mockResolvedValue(undefined),
  };
  service.careSessionService = {
    onVisitEnded: jest.fn().mockResolvedValue(undefined),
  };
  service.dataSource = {
    transaction: jest.fn((cb: (manager: unknown) => unknown) => cb({})),
  };
  service.logger = { error: jest.fn() };
  return service;
}

const completedVisit = (overrides: Record<string, unknown> = {}) => ({
  id: 'v1',
  clientId: 'c1',
  orgId: 'org-1',
  dspId: 'd1',
  status: SHIFT_STATUS.COMPLETED,
  hoursSubtracted: true,
  isAdminOnly: false,
  startedAt: new Date('2026-08-24T10:00:00Z'),
  endedAt: new Date('2026-08-24T14:00:00Z'),
  ...overrides,
});

describe('HIGH-BUG-06: re-timing a completed shift posts the hours delta', () => {
  it('refunds the old 8h deduction and re-deducts when the shift is shortened to 4h', async () => {
    const service = buildService();
    service.visitRepository.findOne.mockResolvedValue(completedVisit());
    service.patientHoursService.getNetDeductionForVisit.mockResolvedValue(8);

    const delta = await service.rebalanceHoursAfterRetime('v1', 'admin-1');

    expect(delta).toBe(-4);
    expect(
      service.patientHoursService.refundClockInDeduction,
    ).toHaveBeenCalledWith('c1', 8, 'v1', 'admin-1', '2026-08');
    expect(service.patientHoursService.refundPoolDeductions).toHaveBeenCalled();
    expect(service.visitRepository.update).toHaveBeenCalledWith('v1', {
      hoursSubtracted: false,
    });
    expect(service.applyBillableHoursDeductionIfEligible).toHaveBeenCalledWith(
      'v1',
      SHIFT_STATUS.COMPLETED,
      'admin-1',
      { allowHoursOverflow: true },
    );
  });

  it('writes nothing when the net deduction already matches', async () => {
    const service = buildService();
    service.visitRepository.findOne.mockResolvedValue(completedVisit());
    service.patientHoursService.getNetDeductionForVisit.mockResolvedValue(4);

    const delta = await service.rebalanceHoursAfterRetime('v1');

    expect(delta).toBe(0);
    expect(
      service.patientHoursService.refundClockInDeduction,
    ).not.toHaveBeenCalled();
    expect(
      service.applyBillableHoursDeductionIfEligible,
    ).not.toHaveBeenCalled();
  });

  it('leaves visits that were never deducted to the reconciler', async () => {
    const service = buildService();
    service.visitRepository.findOne.mockResolvedValue(
      completedVisit({ hoursSubtracted: false }),
    );

    expect(await service.rebalanceHoursAfterRetime('v1')).toBe(0);
    expect(
      service.patientHoursService.getNetDeductionForVisit,
    ).not.toHaveBeenCalled();
  });
});

describe('HIGH-BUG-06: deleting a shift refunds what it consumed', () => {
  it('refunds net hours and mileage of a completed shift', async () => {
    const service = buildService();
    service.visitRepository.findOne.mockResolvedValue(completedVisit());
    service.patientHoursService.getNetDeductionForVisit.mockResolvedValue(4);
    service.patientMilesService.getNetDeductionForVisit.mockResolvedValue(12);

    await service.remove('v1', 'admin-1');

    expect(service.visitRepository.softDelete).toHaveBeenCalledWith('v1');
    expect(
      service.patientHoursService.refundClockInDeduction,
    ).toHaveBeenCalledWith('c1', 4, 'v1', 'admin-1', '2026-08');
    expect(
      service.patientMilesService.refundMileageDeduction,
    ).toHaveBeenCalledWith('c1', 12, 'v1', 'admin-1', '2026-08');
  });

  it('closes the care session of a deleted running shift', async () => {
    const service = buildService();
    service.visitRepository.findOne.mockResolvedValue(
      completedVisit({
        status: SHIFT_STATUS.RUNNING,
        endedAt: null,
        hoursSubtracted: false,
        careSessionId: 'session-1',
      }),
    );

    await service.remove('v1', 'admin-1');

    expect(service.careSessionService.onVisitEnded).toHaveBeenCalled();
    expect(
      service.patientHoursService.refundClockInDeduction,
    ).not.toHaveBeenCalled();
  });
});
