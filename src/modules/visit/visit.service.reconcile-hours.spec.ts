import { SHIFT_STATUS } from '@common/constants';
import { RECONCILE_SKIP_NO_BILLABLE_HOURS, VisitService } from './visit.service';

type ReconcilerHarness = {
  reconcileStuckHoursDeductions: VisitService['reconcileStuckHoursDeductions'];
  applyBillableHoursDeductionIfEligible: jest.Mock;
  resolveStaleRunningVisits: jest.Mock;
  visitRepository: {
    createQueryBuilder: jest.Mock;
    update: jest.Mock;
    findOne: jest.Mock;
  };
  patientHoursService: { hasNetClockInDeductionForVisit: jest.Mock };
  logger: { log: jest.Mock; warn: jest.Mock };
};

type Visit = { id: string; hoursReconcileSkipReason: string | null };

function buildService(fresh: Visit[], skipped: Visit[]) {
  const orderCalls: Array<Array<[string, string?, string?]>> = [];
  const batches = [fresh, skipped];
  let call = 0;
  const service = Object.create(
    VisitService.prototype,
  ) as unknown as ReconcilerHarness;
  service.visitRepository = {
    createQueryBuilder: jest.fn(() => {
      const orders: Array<[string, string?, string?]> = [];
      orderCalls.push(orders);
      const rows = batches[call++] ?? [];
      const chain = {
        where: jest.fn(() => chain),
        andWhere: jest.fn(() => chain),
        orderBy: jest.fn((col: string, dir?: string, nulls?: string) => {
          orders.push([col, dir, nulls]);
          return chain;
        }),
        addOrderBy: jest.fn((col: string, dir?: string) => {
          orders.push([col, dir]);
          return chain;
        }),
        take: jest.fn(() => chain),
        getMany: jest.fn().mockResolvedValue([...rows]),
      };
      return chain;
    }),
    update: jest.fn().mockResolvedValue(undefined),
    findOne: jest.fn().mockResolvedValue({ id: 'x', hoursSubtracted: false }),
  };
  service.patientHoursService = {
    hasNetClockInDeductionForVisit: jest.fn().mockResolvedValue(false),
  };
  service.applyBillableHoursDeductionIfEligible = jest
    .fn()
    .mockResolvedValue(undefined);
  service.resolveStaleRunningVisits = jest.fn().mockResolvedValue(undefined);
  service.logger = { log: jest.fn(), warn: jest.fn() };
  return { service, orderCalls };
}

describe('reconcileStuckHoursDeductions (MED-BUG-03)', () => {
  it('records a skip reason for a zero-hour visit instead of counting it reconciled', async () => {
    const { service } = buildService(
      [{ id: 'zero', hoursReconcileSkipReason: null }],
      [],
    );
    // No deduction was written: the visit is still not hoursSubtracted.
    service.visitRepository.findOne.mockResolvedValue({
      id: 'zero',
      hoursSubtracted: false,
    });

    await service.reconcileStuckHoursDeductions();

    expect(service.visitRepository.update).toHaveBeenCalledWith(
      'zero',
      expect.objectContaining({
        hoursReconcileSkipReason: RECONCILE_SKIP_NO_BILLABLE_HOURS,
        lastReconcileAttemptAt: expect.any(Date),
      }),
    );
  });

  it('records the error and attempt time for an "exceeds hours" visit', async () => {
    const { service } = buildService(
      [{ id: 'over', hoursReconcileSkipReason: null }],
      [],
    );
    service.applyBillableHoursDeductionIfEligible.mockRejectedValue(
      new Error('Cannot submit shift: billable hours exceed available hours'),
    );

    await service.reconcileStuckHoursDeductions();

    expect(service.visitRepository.update).toHaveBeenCalledWith(
      'over',
      expect.objectContaining({
        hoursReconcileSkipReason: expect.stringMatching(/exceed/),
        lastReconcileAttemptAt: expect.any(Date),
      }),
    );
  });

  it('deducts again when the earlier deduction was refunded (net ledger is zero)', async () => {
    const { service } = buildService(
      [{ id: 'refunded', hoursReconcileSkipReason: null }],
      [],
    );
    service.patientHoursService.hasNetClockInDeductionForVisit.mockResolvedValue(
      false,
    );
    service.visitRepository.findOne.mockResolvedValue({
      id: 'refunded',
      hoursSubtracted: true,
    });

    await service.reconcileStuckHoursDeductions();

    expect(service.applyBillableHoursDeductionIfEligible).toHaveBeenCalledWith(
      'refunded',
      SHIFT_STATUS.COMPLETED,
    );
    expect(service.visitRepository.update).toHaveBeenCalledWith(
      'refunded',
      expect.objectContaining({ hoursReconcileSkipReason: null }),
    );
  });

  it('marks a visit with a net deduction as done without deducting twice', async () => {
    const { service } = buildService(
      [{ id: 'done', hoursReconcileSkipReason: null }],
      [],
    );
    service.patientHoursService.hasNetClockInDeductionForVisit.mockResolvedValue(
      true,
    );

    await service.reconcileStuckHoursDeductions();

    expect(service.applyBillableHoursDeductionIfEligible).not.toHaveBeenCalled();
    expect(service.visitRepository.update).toHaveBeenCalledWith(
      'done',
      expect.objectContaining({ hoursSubtracted: true }),
    );
  });

  it('pages previously failed visits by lastReconcileAttemptAt, oldest first', async () => {
    const { service, orderCalls } = buildService(
      [],
      [{ id: 'failed', hoursReconcileSkipReason: 'exceeds' }],
    );

    await service.reconcileStuckHoursDeductions();

    expect(orderCalls[1][0]).toEqual([
      'visit.lastReconcileAttemptAt',
      'ASC',
      'NULLS FIRST',
    ]);
  });
});
