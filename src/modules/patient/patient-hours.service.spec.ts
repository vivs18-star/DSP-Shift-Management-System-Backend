/* eslint-disable @typescript-eslint/no-unsafe-return */
import { PatientHoursService } from './patient-hours.service';
import { PatientHoursAdjustment } from './entities/patient-hours-adjustment.entity';
import { Patient } from './entities/patient.entity';

type QbCalls = { andWhere: jest.Mock };

function makeQueryBuilder(result: unknown, kind: 'one' | 'many' = 'one') {
  const qb: Record<string, jest.Mock> = {};
  for (const method of [
    'select',
    'addSelect',
    'where',
    'andWhere',
    'groupBy',
  ]) {
    qb[method] = jest.fn(() => qb);
  }
  qb.getRawOne = jest.fn().mockResolvedValue(kind === 'one' ? result : null);
  qb.getRawMany = jest.fn().mockResolvedValue(kind === 'many' ? result : []);
  qb.getOne = jest.fn().mockResolvedValue(kind === 'one' ? result : null);
  return qb;
}

const andWhereClauses = (qb: QbCalls) =>
  qb.andWhere.mock.calls.map(([clause]: [string]) => clause);

describe('PatientHoursService ledger', () => {
  const patientId = 'patient-1';
  const visitId = 'visit-1';
  const orgId = 'org-1';
  const monthKey = '2026-01';

  const patientRepository = { findOne: jest.fn(), save: jest.fn() };
  const adjustmentRepository = { createQueryBuilder: jest.fn() };
  const bucketRepository = { findOne: jest.fn() };
  const poolAllocationRepository = { find: jest.fn() };
  const poolBucketRepository = { findOne: jest.fn() };

  const bucketRepo = {
    findOne: jest.fn(),
    create: jest.fn((value) => value),
    save: jest.fn(),
  };

  const manager = {
    findOne: jest.fn(),
    getRepository: jest.fn(() => bucketRepo),
    create: jest.fn((_entity, value) => value),
    save: jest.fn(),
    update: jest.fn(),
    query: jest.fn(),
  };

  const dataSource = {
    // eslint-disable-next-line @typescript-eslint/require-await
    transaction: jest.fn(async (cb) => cb(manager)),
  };

  const service = new PatientHoursService(
    patientRepository as never,
    adjustmentRepository as never,
    bucketRepository as never,
    poolAllocationRepository as never,
    poolBucketRepository as never,
    dataSource as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    manager.findOne.mockResolvedValue({
      id: patientId,
      orgId,
      availableHours: 100,
      monthlyHoursAllocation: 100,
    });
    manager.getRepository.mockReturnValue(bucketRepo);
    bucketRepo.findOne.mockResolvedValue({
      orgId,
      patientId,
      monthKey,
      currentBalance: 100,
    });
  });

  describe('applyClockInDeduction', () => {
    it('writes nothing when another worker already claimed the visit', async () => {
      // The claim UPDATE matches zero rows because hours_subtracted is already
      // true, which is how the double-charge race is cut off.
      manager.query.mockResolvedValue([]);

      await service.applyClockInDeduction(
        patientId,
        4,
        visitId,
        'user-1',
        monthKey,
      );

      expect(bucketRepo.save).not.toHaveBeenCalled();
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('deducts once when it wins the claim', async () => {
      manager.query.mockResolvedValue([{ id: visitId }]);

      await service.applyClockInDeduction(
        patientId,
        4,
        visitId,
        'user-1',
        monthKey,
      );

      expect(bucketRepo.save).toHaveBeenCalledTimes(1);
      expect(bucketRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ currentBalance: 96 }),
      );
      expect(manager.save).toHaveBeenCalledWith(
        PatientHoursAdjustment,
        expect.objectContaining({ hoursDelta: -4, visitId }),
      );
    });

    it('claims the visit conditionally rather than unconditionally', async () => {
      manager.query.mockResolvedValue([{ id: visitId }]);

      await service.applyClockInDeduction(
        patientId,
        4,
        visitId,
        'user-1',
        monthKey,
      );

      const [sql, params] = manager.query.mock.calls[0] as [string, unknown[]];
      expect(sql).toContain('hours_subtracted = false');
      expect(sql).toContain('RETURNING id');
      expect(params).toEqual([visitId]);
    });

    it('claims the visit before touching any balance', async () => {
      manager.query.mockResolvedValue([]);

      await service.applyClockInDeduction(
        patientId,
        4,
        visitId,
        'user-1',
        monthKey,
      );

      // A claim that loses must not have read or written the bucket at all.
      expect(manager.query).toHaveBeenCalledTimes(1);
      expect(bucketRepo.findOne).not.toHaveBeenCalled();
    });

    it('takes row locks in the Patient -> visits -> bucket order', async () => {
      manager.query.mockResolvedValue([{ id: visitId }]);

      await service.applyClockInDeduction(
        patientId,
        4,
        visitId,
        'user-1',
        monthKey,
      );

      expect(manager.findOne).toHaveBeenCalledWith(
        Patient,
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
      expect(bucketRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
    });

    it('ignores non-positive hours without opening a transaction', async () => {
      await service.applyClockInDeduction(patientId, 0, visitId);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('writes exactly one deduction when two claims race on one visit', async () => {
      // Emulates the conditional UPDATE: only the first caller flips the flag.
      let hoursSubtracted = false;
      manager.query.mockImplementation(() => {
        if (hoursSubtracted) return Promise.resolve([]);
        hoursSubtracted = true;
        return Promise.resolve([{ id: visitId }]);
      });

      await Promise.all([
        service.applyClockInDeduction(patientId, 4, visitId, 'w1', monthKey),
        service.applyClockInDeduction(patientId, 4, visitId, 'w2', monthKey),
      ]);

      const ledgerWrites = manager.save.mock.calls.filter(
        ([entity]) => entity === PatientHoursAdjustment,
      );
      expect(ledgerWrites).toHaveLength(1);
      expect(bucketRepo.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('applyClockInDeductionWithManager', () => {
    it('rejects before writing when the balance cannot cover the shift', async () => {
      manager.query.mockResolvedValue([{ id: visitId }]);
      bucketRepo.findOne.mockResolvedValue({
        orgId,
        patientId,
        monthKey,
        currentBalance: 0.5,
      });

      await expect(
        service.applyClockInDeductionWithManager(
          manager as never,
          patientId,
          4,
          visitId,
          'user-1',
          monthKey,
          undefined,
          { rejectIfExceedsBalance: true },
        ),
      ).rejects.toThrow(/exceed available hours/);
      expect(bucketRepo.save).not.toHaveBeenCalled();
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('lets an explicit overflow (forceSubmit) take the balance negative', async () => {
      manager.query.mockResolvedValue([{ id: visitId }]);
      bucketRepo.findOne.mockResolvedValue({
        orgId,
        patientId,
        monthKey,
        currentBalance: 1,
      });

      await expect(
        service.applyClockInDeductionWithManager(
          manager as never,
          patientId,
          4,
          visitId,
          'user-1',
          monthKey,
        ),
      ).resolves.toBe(true);
      expect(bucketRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ currentBalance: -3 }),
      );
    });

    it('uses the caller transaction instead of opening its own', async () => {
      manager.query.mockResolvedValue([{ id: visitId }]);

      await service.applyClockInDeductionWithManager(
        manager as never,
        patientId,
        4,
        visitId,
      );

      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('returns false when the visit was already claimed', async () => {
      manager.query.mockResolvedValue([]);

      await expect(
        service.applyClockInDeductionWithManager(
          manager as never,
          patientId,
          4,
          visitId,
        ),
      ).resolves.toBe(false);
    });
  });

  describe('refundClockInDeduction', () => {
    it('stamps reversed_at on the deduction it is reversing', async () => {
      await service.refundClockInDeduction(
        patientId,
        4,
        visitId,
        'user-1',
        monthKey,
      );

      expect(manager.update).toHaveBeenCalledWith(
        PatientHoursAdjustment,
        expect.objectContaining({ visitId }),
        expect.objectContaining({ reversedAt: expect.any(Date) }),
      );
      expect(manager.findOne).toHaveBeenCalledWith(
        Patient,
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
      expect(bucketRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
    });

    it('stamps the reversal before writing the compensating row', async () => {
      // Writing the refund first would collide with the partial unique index,
      // since the original deduction would still occupy the slot.
      const order: string[] = [];
      manager.update.mockImplementation(() => {
        order.push('stamp');
        return Promise.resolve({});
      });
      manager.save.mockImplementation((entity: unknown) => {
        if (entity === PatientHoursAdjustment) order.push('refund');
        return Promise.resolve({});
      });

      await service.refundClockInDeduction(
        patientId,
        4,
        visitId,
        'user-1',
        monthKey,
      );

      expect(order).toEqual(['stamp', 'refund']);
    });

    it('keeps the reversed deduction row instead of deleting it', async () => {
      await service.refundClockInDeduction(
        patientId,
        4,
        visitId,
        'user-1',
        monthKey,
      );

      expect(bucketRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ currentBalance: 104 }),
      );
      expect((manager as { delete?: unknown }).delete).toBeUndefined();
    });
  });

  describe('hasClockInDeductionForVisit', () => {
    it('ignores a deduction that has already been reversed', async () => {
      const qb = makeQueryBuilder(null);
      adjustmentRepository.createQueryBuilder.mockReturnValue(qb);

      await service.hasClockInDeductionForVisit(visitId);

      expect(andWhereClauses(qb as unknown as QbCalls)).toContain(
        'adjustment.reversed_at IS NULL',
      );
    });
  });

  describe('pool-aware reads', () => {
    it('MED-BUG-03: a refunded deduction nets to zero and is not "already deducted"', async () => {
      adjustmentRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder({ total: '0' }),
      );
      await expect(
        service.hasNetClockInDeductionForVisit(visitId),
      ).resolves.toBe(false);

      const qb = makeQueryBuilder({ total: '-4' });
      adjustmentRepository.createQueryBuilder.mockReturnValue(qb);
      await expect(
        service.hasNetClockInDeductionForVisit(visitId),
      ).resolves.toBe(true);
      expect(andWhereClauses(qb as unknown as QbCalls)).toContain(
        'adj.pool_key IS NULL',
      );
    });
    it('excludes pool rows from the net deduction for a visit', async () => {
      // A 2:1 shift writes a main row of -H plus pool rows summing to about -H.
      // Including both would refund twice.
      const qb = makeQueryBuilder({ total: '-4' });
      adjustmentRepository.createQueryBuilder.mockReturnValue(qb);

      await expect(service.getNetDeductionForVisit(visitId)).resolves.toBe(4);
      expect(andWhereClauses(qb as unknown as QbCalls)).toContain(
        'adj.pool_key IS NULL',
      );
    });

    it('excludes pool rows from monthly shift hours used', async () => {
      patientRepository.findOne.mockResolvedValue({ id: patientId, orgId });
      const qb = makeQueryBuilder({ total: '-8' });
      adjustmentRepository.createQueryBuilder.mockReturnValue(qb);

      await service.getShiftHoursUsedForMonth(patientId, orgId, monthKey);

      expect(andWhereClauses(qb as unknown as QbCalls)).toContain(
        'adj.poolKey IS NULL',
      );
    });
  });

  describe('refundPoolDeductions', () => {
    it('skips pools whose deduction was already refunded', async () => {
      // A pool netting to zero has been reverted once already; refunding again
      // would credit hours the client never used.
      adjustmentRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([{ poolKey: 'pool-a', netDelta: '0' }], 'many'),
      );

      await service.refundPoolDeductions(
        patientId,
        visitId,
        'user-1',
        monthKey,
      );

      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('refunds only pools still carrying a net debit', async () => {
      adjustmentRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder(
          [
            { poolKey: 'pool-a', netDelta: '0' },
            { poolKey: 'pool-b', netDelta: '-2' },
          ],
          'many',
        ),
      );
      manager.findOne.mockResolvedValue(null);

      await service.refundPoolDeductions(
        patientId,
        visitId,
        'user-1',
        monthKey,
      );

      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    });
  });
});
