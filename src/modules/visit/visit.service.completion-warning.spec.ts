import { BadRequestException } from '@nestjs/common';
import { SHIFT_STATUS } from '@common/constants';
import { VisitService } from './visit.service';

type CompletionInternals = {
  runSyncedVisitCompletion: (
    visit: {
      id: string;
      clientId: string;
      dspId?: string;
    },
    orgId: string,
  ) => Promise<string | null>;
  reconcileAvailableHoursDeduction: (
    visitId: string,
    actorUserId?: string,
  ) => Promise<void>;
  applyBillableHoursDeductionIfEligible: jest.Mock;
  applyMileageDeductionIfEligible: jest.Mock;
  visitRepository: { findOne: jest.Mock; update: jest.Mock };
  patientHoursService: { hasClockInDeductionForVisit: jest.Mock };
  dataSource: { transaction: jest.Mock };
  careSessionService: { onVisitEnded: jest.Mock };
  activateQueuedVisits: jest.Mock;
  logger: { error: jest.Mock };
};

function buildService(): CompletionInternals {
  const service = Object.create(
    VisitService.prototype,
  ) as unknown as CompletionInternals;
  service.applyBillableHoursDeductionIfEligible = jest
    .fn()
    .mockResolvedValue(undefined);
  service.applyMileageDeductionIfEligible = jest
    .fn()
    .mockResolvedValue(undefined);
  service.visitRepository = {
    findOne: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
  };
  service.patientHoursService = {
    hasClockInDeductionForVisit: jest.fn().mockResolvedValue(false),
  };
  service.careSessionService = {
    onVisitEnded: jest.fn().mockResolvedValue(undefined),
  };
  service.dataSource = {
    transaction: jest.fn((cb: (manager: unknown) => unknown) => cb({})),
  };
  service.activateQueuedVisits = jest.fn().mockResolvedValue([]);
  service.logger = { error: jest.fn() };
  return service;
}

describe('offline completion when hours cannot be deducted', () => {
  it('keeps the visit completed, closes the session, and records a skip reason', async () => {
    const service = buildService();
    service.applyBillableHoursDeductionIfEligible.mockRejectedValue(
      new BadRequestException('zero hours'),
    );

    const warning = await service.runSyncedVisitCompletion(
      { id: 'v1', clientId: 'c1', dspId: 'd1' },
      'org-1',
    );

    expect(warning).toMatch(/zero hours/);
    expect(service.visitRepository.update).toHaveBeenCalledWith(
      'v1',
      expect.objectContaining({
        hoursReconcileSkipReason: expect.stringMatching(/zero hours/),
      }),
    );
    expect(service.careSessionService.onVisitEnded).toHaveBeenCalled();
    expect(service.activateQueuedVisits).toHaveBeenCalledWith('c1', 'org-1');
  });
});

describe('reconcileAvailableHoursDeduction', () => {
  it('leaves an already-deducted visit unchanged', async () => {
    const service = buildService();
    service.visitRepository.findOne.mockResolvedValue({
      id: 'v1',
      status: SHIFT_STATUS.COMPLETED,
      hoursSubtracted: true,
      hoursReconcileSkipReason: null,
    });
    service.patientHoursService.hasClockInDeductionForVisit.mockResolvedValue(
      true,
    );

    await service.reconcileAvailableHoursDeduction('v1', 'user-1');

    expect(service.visitRepository.update).not.toHaveBeenCalled();
    expect(
      service.applyBillableHoursDeductionIfEligible,
    ).not.toHaveBeenCalled();
  });
});
