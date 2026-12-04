import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { successResponse } from '@common/utils';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import { toNumber } from '@common/utils/numbers';
import {
  DataSource,
  EntityManager,
  IsNull,
  LessThan,
  Repository,
} from 'typeorm';
import { Patient } from './entities/patient.entity';
import { PatientHoursAdjustment } from './entities/patient-hours-adjustment.entity';
import { PatientHoursAdjustmentType } from './patient-hours.types';
import { PatientHoursMonthlyBucket } from './entities/patient-hours-monthly-bucket.entity';
import { PatientPoolAllocation } from './entities/patient-pool-allocation.entity';
import { PatientPoolMonthlyBucket } from './entities/patient-pool-monthly-bucket.entity';

function monthKeyFromDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function currentMonthKey(): string {
  return monthKeyFromDate(new Date());
}

function normalizeMonthKey(month?: string | null): string {
  if (!month) return currentMonthKey();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new BadRequestException('month must be in YYYY-MM format');
  }
  return month;
}

@Injectable()
export class PatientHoursService {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(PatientHoursAdjustment)
    private readonly adjustmentRepository: Repository<PatientHoursAdjustment>,
    @InjectRepository(PatientHoursMonthlyBucket)
    private readonly bucketRepository: Repository<PatientHoursMonthlyBucket>,
    @InjectRepository(PatientPoolAllocation)
    private readonly poolAllocationRepository: Repository<PatientPoolAllocation>,
    @InjectRepository(PatientPoolMonthlyBucket)
    private readonly poolBucketRepository: Repository<PatientPoolMonthlyBucket>,
    private readonly dataSource: DataSource,
  ) {}

  private async getOrCreateMonthlyBucket(
    patient: Patient,
    monthKey: string,
  ): Promise<PatientHoursMonthlyBucket> {
    let bucket = await this.bucketRepository.findOne({
      where: { patientId: patient.id, monthKey },
    });
    if (bucket) return bucket;

    const initialBalance =
      patient.monthlyHoursAllocation == null
        ? toNumber(patient.availableHours)
        : toNumber(patient.monthlyHoursAllocation);

    bucket = this.bucketRepository.create({
      orgId: patient.orgId,
      patientId: patient.id,
      monthKey,
      startingBalance: initialBalance,
      currentBalance: initialBalance,
    });
    return this.bucketRepository.save(bucket);
  }

  private async getCurrentBalanceForMonth(
    patientId: string,
    orgId: string,
    month?: string,
  ): Promise<{
    month: string;
    rgAllocatedBalance: number;
    clientTotalAllocatedHours: number;
  }> {
    const patient = await this.getPatientOrThrow(patientId, orgId);
    const selectedMonth = normalizeMonthKey(month);
    const bucket = await this.getOrCreateMonthlyBucket(patient, selectedMonth);
    return {
      month: selectedMonth,
      rgAllocatedBalance: toNumber(bucket.currentBalance),
      clientTotalAllocatedHours: toNumber(patient.monthlyHoursAllocation),
    };
  }

  async getBalanceSummary(patientId: string, orgId: string, month?: string) {
    const summary = await this.getCurrentBalanceForMonth(
      patientId,
      orgId,
      month,
    );
    const months = await this.bucketRepository
      .createQueryBuilder('bucket')
      .select('bucket.month_key', 'monthKey')
      .where('bucket.patient_id = :patientId', { patientId })
      .andWhere('bucket.org_id = :orgId', { orgId })
      .orderBy('bucket.month_key', 'DESC')
      .getRawMany<{ monthKey: string }>();

    const monthOptions = Array.from(
      new Set([summary.month, ...months.map((row) => row.monthKey)]),
    ).sort((a, b) => b.localeCompare(a));

    return successResponse(
      {
        ...summary,
        months: monthOptions,
      },
      'Available hours balance fetched',
    );
  }

  async getBalanceForMonth(
    patientId: string,
    orgId: string,
    month?: string,
  ): Promise<number> {
    const summary = await this.getCurrentBalanceForMonth(
      patientId,
      orgId,
      month,
    );
    return summary.rgAllocatedBalance;
  }

  async hasClockInDeductionForVisit(visitId: string): Promise<boolean> {
    const deduction = await this.adjustmentRepository
      .createQueryBuilder('adjustment')
      .where('adjustment.visit_id = :visitId', { visitId })
      .andWhere('adjustment.adjustment_type = :type', {
        type: PatientHoursAdjustmentType.CLOCK_IN_DEDUCT,
      })
      .andWhere('adjustment.hours_delta < 0')
      .andWhere('adjustment.reversed_at IS NULL')
      .getOne();
    return deduction != null;
  }

  /**
   * MED-BUG-03: whether the net ledger for a visit's main balance still holds
   * a deduction. Sums every main-balance CLOCK_IN_DEDUCT row (debits and the
   * positive refund rows written against them), so a deduction that was
   * refunded nets to zero and no longer counts as "already deducted".
   */
  async hasNetClockInDeductionForVisit(visitId: string): Promise<boolean> {
    const result = await this.adjustmentRepository
      .createQueryBuilder('adj')
      .select('SUM(adj.hours_delta)', 'total')
      .where('adj.visit_id = :visitId', { visitId })
      .andWhere('adj.adjustment_type = :type', {
        type: PatientHoursAdjustmentType.CLOCK_IN_DEDUCT,
      })
      .andWhere('adj.pool_key IS NULL')
      .getRawOne<{ total: string | null }>();
    return toNumber(result?.total) < -0.005;
  }

  /**
   * Returns the net hours deducted from the client's main balance for a visit
   * (positive number). Pool rows are excluded: a 2:1 shift writes a main row of
   * -H plus pool rows totalling about -H, so summing both refunds twice.
   */
  async getNetDeductionForVisit(visitId: string): Promise<number> {
    const result = await this.adjustmentRepository
      .createQueryBuilder('adj')
      .select('SUM(adj.hours_delta)', 'total')
      .where('adj.visit_id = :visitId', { visitId })
      .andWhere('adj.adjustment_type = :type', {
        type: PatientHoursAdjustmentType.CLOCK_IN_DEDUCT,
      })
      .andWhere('adj.pool_key IS NULL')
      .getRawOne<{ total: string | null }>();
    return Math.abs(toNumber(result?.total));
  }

  /**
   * Clock-in deductions intentionally allow negative balances (unlike manual
   * adjustments which throw when `after < 0`). This tracks the "debt" so
   * admins can see the client exceeded their allocation.
   */
  async applyClockInDeduction(
    patientId: string,
    hoursToSubtract: number,
    visitId: string,
    actorUserId?: string,
    month?: string,
    poolBreakdown?: Record<string, number>,
  ): Promise<void> {
    if (hoursToSubtract <= 0) return;

    await this.dataSource.transaction(async (manager) => {
      await this.applyClockInDeductionWithManager(
        manager,
        patientId,
        hoursToSubtract,
        visitId,
        actorUserId,
        month,
        poolBreakdown,
      );
    });
  }

  /**
   * Same as applyClockInDeduction, but inside the caller's transaction so a
   * clock-out can commit its COMPLETED status and the deduction together
   * (CRIT-BUG-03). Returns true only when this call claimed the visit and
   * wrote the deduction.
   *
   * With `rejectIfExceedsBalance`, the balance is checked under the bucket row
   * lock and a BadRequestException is thrown before anything is written, so
   * the caller's transaction rolls back as a whole.
   */
  async applyClockInDeductionWithManager(
    manager: EntityManager,
    patientId: string,
    hoursToSubtract: number,
    visitId: string,
    actorUserId?: string,
    month?: string,
    poolBreakdown?: Record<string, number>,
    options?: { rejectIfExceedsBalance?: boolean },
  ): Promise<boolean> {
    if (hoursToSubtract <= 0) return false;
    const monthKey = normalizeMonthKey(month);

    {
      // Lock order is Patient -> visits -> bucket in every path that touches
      // the ledger (see onVisitEnded and lockClientClockInRow). Acquiring these
      // in a different order deadlocks once two workers run concurrently.
      const patient = await manager.findOne(Patient, {
        where: { id: patientId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!patient) return false;

      // Claim the visit before any balance is touched. A concurrent reconcile,
      // or a reconcile racing a live clock-out, loses here and writes nothing.
      const claimed: Array<{ id: string }> = await manager.query(
        `UPDATE visits SET hours_subtracted = true
         WHERE id = $1 AND hours_subtracted = false
         RETURNING id`,
        [visitId],
      );
      if (!claimed?.length) return false;

      const bucketRepo = manager.getRepository(PatientHoursMonthlyBucket);
      let bucket = await bucketRepo.findOne({
        where: { patientId, monthKey },
        lock: { mode: 'pessimistic_write' },
      });
      if (!bucket) {
        const initialBalance =
          patient.monthlyHoursAllocation == null
            ? toNumber(patient.availableHours)
            : toNumber(patient.monthlyHoursAllocation);
        bucket = bucketRepo.create({
          orgId: patient.orgId,
          patientId,
          monthKey,
          startingBalance: initialBalance,
          currentBalance: initialBalance,
        });
      }
      const before = toNumber(bucket.currentBalance);
      if (options?.rejectIfExceedsBalance && hoursToSubtract > before) {
        // Thrown inside the transaction: the claim above is rolled back too.
        throw new BadRequestException(
          `Cannot submit shift: billable hours (${hoursToSubtract.toFixed(2)}) exceed available hours (${before.toFixed(2)}).`,
        );
      }
      const after = before - hoursToSubtract;
      bucket.currentBalance = after;
      await bucketRepo.save(bucket);
      if (monthKey === currentMonthKey()) {
        patient.availableHours = after;
        await manager.save(Patient, patient);
      }

      const entry = manager.create(PatientHoursAdjustment, {
        orgId: patient.orgId,
        patientId,
        adjustmentType: PatientHoursAdjustmentType.CLOCK_IN_DEDUCT,
        hoursDelta: -hoursToSubtract,
        balanceBefore: before,
        balanceAfter: after,
        visitId,
        createdBy: actorUserId ?? null,
        monthKey,
        note: 'Billable hours deducted (shift time minus lunch and break)',
      });
      await manager.save(PatientHoursAdjustment, entry);

      // Per-pool deductions within the same transaction
      if (poolBreakdown && Object.keys(poolBreakdown).length > 0) {
        await this.applyPoolDeductionsWithManager(
          manager,
          patient,
          poolBreakdown,
          visitId,
          actorUserId,
          monthKey,
        );
      }
    }
    return true;
  }

  async refundClockInDeduction(
    patientId: string,
    hoursToRefund: number,
    visitId: string,
    actorUserId?: string,
    month?: string,
  ): Promise<void> {
    if (hoursToRefund <= 0) return;
    const monthKey = normalizeMonthKey(month);

    await this.dataSource.transaction(async (manager) => {
      const patient = await manager.findOne(Patient, {
        where: { id: patientId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!patient) return;
      const bucketRepo = manager.getRepository(PatientHoursMonthlyBucket);
      let bucket = await bucketRepo.findOne({
        where: { patientId, monthKey },
        lock: { mode: 'pessimistic_write' },
      });
      if (!bucket) {
        const initialBalance =
          patient.monthlyHoursAllocation == null
            ? toNumber(patient.availableHours)
            : toNumber(patient.monthlyHoursAllocation);
        bucket = bucketRepo.create({
          orgId: patient.orgId,
          patientId,
          monthKey,
          startingBalance: initialBalance,
          currentBalance: initialBalance,
        });
      }
      const before = toNumber(bucket.currentBalance);
      const after = before + hoursToRefund;
      bucket.currentBalance = after;
      await bucketRepo.save(bucket);
      if (monthKey === currentMonthKey()) {
        patient.availableHours = after;
        await manager.save(Patient, patient);
      }

      // Release the index slot held by the deduction being reversed. The
      // original row is kept for audit; only its reversed_at is set.
      await manager.update(
        PatientHoursAdjustment,
        {
          visitId,
          adjustmentType: PatientHoursAdjustmentType.CLOCK_IN_DEDUCT,
          poolKey: IsNull(),
          hoursDelta: LessThan(0),
          reversedAt: IsNull(),
        },
        { reversedAt: new Date() },
      );

      const entry = manager.create(PatientHoursAdjustment, {
        orgId: patient.orgId,
        patientId,
        adjustmentType: PatientHoursAdjustmentType.CLOCK_IN_DEDUCT,
        hoursDelta: hoursToRefund,
        balanceBefore: before,
        balanceAfter: after,
        visitId,
        createdBy: actorUserId ?? null,
        monthKey,
        note: 'Hours refunded — clock-in reversed',
      });
      await manager.save(PatientHoursAdjustment, entry);
    });
  }

  // ─── Per-pool deduction / refund ─────────────────────────────────────

  /**
   * Deduct hours from specific pool buckets. Called at clock-out with a
   * breakdown computed from care-staffing interval overlaps.
   */
  async applyPoolDeductions(
    patientId: string,
    poolBreakdown: Record<string, number>,
    visitId: string,
    actorUserId?: string,
    month?: string,
  ): Promise<void> {
    const monthKey = normalizeMonthKey(month);

    await this.dataSource.transaction(async (manager) => {
      const patient = await manager.findOne(Patient, {
        where: { id: patientId },
      });
      if (!patient) return;

      await this.applyPoolDeductionsWithManager(
        manager,
        patient,
        poolBreakdown,
        visitId,
        actorUserId,
        monthKey,
      );
    });
  }

  private async applyPoolDeductionsWithManager(
    manager: EntityManager,
    patient: Patient,
    poolBreakdown: Record<string, number>,
    visitId: string,
    actorUserId?: string,
    monthKey?: string,
  ): Promise<void> {
    const poolBucketRepo = manager.getRepository(PatientPoolMonthlyBucket);
    const poolAllocRepo = manager.getRepository(PatientPoolAllocation);
    const adjRepo = manager.getRepository(PatientHoursAdjustment);

    for (const [poolKey, hoursToSubtract] of Object.entries(poolBreakdown)) {
      if (hoursToSubtract <= 0) continue;

      let bucket = await poolBucketRepo.findOne({
        where: { patientId: patient.id, poolKey, monthKey },
      });
      if (!bucket) {
        const allocation = await poolAllocRepo.findOne({
          where: { patientId: patient.id, poolKey },
        });
        const initial = allocation ? toNumber(allocation.monthlyAllocation) : 0;
        bucket = poolBucketRepo.create({
          orgId: patient.orgId,
          patientId: patient.id,
          poolKey,
          monthKey,
          startingBalance: initial,
          currentBalance: initial,
        });
      }

      const before = toNumber(bucket.currentBalance);
      const after = before - hoursToSubtract;
      bucket.currentBalance = after;
      await poolBucketRepo.save(bucket);

      const entry = adjRepo.create({
        orgId: patient.orgId,
        patientId: patient.id,
        adjustmentType: PatientHoursAdjustmentType.CLOCK_IN_DEDUCT,
        hoursDelta: -hoursToSubtract,
        balanceBefore: before,
        balanceAfter: after,
        visitId,
        createdBy: actorUserId ?? null,
        monthKey,
        poolKey,
        note: `Billable ${poolKey} hours deducted`,
      });
      await adjRepo.save(entry);
    }
  }

  /**
   * Refund pool-specific deductions for a visit.
   *
   * Nets prior refunds against the deductions. Refunds are written as
   * CLOCK_IN_REFUND while deductions are CLOCK_IN_DEDUCT, so summing only the
   * deductions would refund every earlier complete/revert cycle again.
   */
  async refundPoolDeductions(
    patientId: string,
    visitId: string,
    actorUserId?: string,
    month?: string,
  ): Promise<void> {
    const monthKey = normalizeMonthKey(month);

    const netByPool = await this.adjustmentRepository
      .createQueryBuilder('adj')
      .select('adj.pool_key', 'poolKey')
      .addSelect('SUM(adj.hours_delta)', 'netDelta')
      .where('adj.visit_id = :visitId', { visitId })
      .andWhere('adj.adjustment_type IN (:...types)', {
        types: [
          PatientHoursAdjustmentType.CLOCK_IN_DEDUCT,
          PatientHoursAdjustmentType.CLOCK_IN_REFUND,
        ],
      })
      .andWhere('adj.pool_key IS NOT NULL')
      .groupBy('adj.pool_key')
      .getRawMany<{ poolKey: string; netDelta: string }>();

    // Only pools still carrying an unrefunded deduction need a reversal.
    const deductions = netByPool.filter((row) => toNumber(row.netDelta) < 0);
    if (!deductions.length) return;

    await this.dataSource.transaction(async (manager) => {
      const patient = await manager.findOne(Patient, {
        where: { id: patientId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!patient) return;

      const poolBucketRepo = manager.getRepository(PatientPoolMonthlyBucket);
      const poolAllocRepo = manager.getRepository(PatientPoolAllocation);
      const adjRepo = manager.getRepository(PatientHoursAdjustment);

      for (const { poolKey, netDelta } of deductions) {
        const hoursToRefund = Math.abs(toNumber(netDelta));
        if (hoursToRefund <= 0) continue;

        let bucket = await poolBucketRepo.findOne({
          where: { patientId, poolKey, monthKey },
          lock: { mode: 'pessimistic_write' },
        });
        if (!bucket) {
          const allocation = await poolAllocRepo.findOne({
            where: { patientId, poolKey },
          });
          const initial = allocation
            ? toNumber(allocation.monthlyAllocation)
            : 0;
          bucket = poolBucketRepo.create({
            orgId: patient.orgId,
            patientId,
            poolKey,
            monthKey,
            startingBalance: initial,
            currentBalance: initial,
          });
        }

        const before = toNumber(bucket.currentBalance);
        const after = before + hoursToRefund;
        bucket.currentBalance = after;
        await poolBucketRepo.save(bucket);

        // Mirrors the main-balance path: stamp the rows being reversed so a
        // later cycle nets to zero instead of refunding them again.
        await adjRepo.update(
          {
            visitId,
            adjustmentType: PatientHoursAdjustmentType.CLOCK_IN_DEDUCT,
            poolKey,
            hoursDelta: LessThan(0),
            reversedAt: IsNull(),
          },
          { reversedAt: new Date() },
        );

        const entry = adjRepo.create({
          orgId: patient.orgId,
          patientId,
          adjustmentType: PatientHoursAdjustmentType.CLOCK_IN_REFUND,
          hoursDelta: hoursToRefund,
          balanceBefore: before,
          balanceAfter: after,
          visitId,
          createdBy: actorUserId ?? null,
          monthKey,
          poolKey,
          note: `${poolKey} hours refunded — reversal`,
        });
        await adjRepo.save(entry);
      }
    });
  }

  /**
   * Get all pool balances for a patient in a given month.
   */
  async getAllPoolBalances(
    patientId: string,
    orgId: string,
    month?: string,
  ): Promise<{
    pools: Array<{
      poolKey: string;
      allocated: number;
      used: number;
      remaining: number;
    }>;
    totalAvailable: number;
    totalUsedByRg: number;
    totalAvailableForRg: number;
  }> {
    const monthKey = normalizeMonthKey(month);
    await this.getPatientOrThrow(patientId, orgId);

    const allocations = await this.poolAllocationRepository.find({
      where: { patientId, orgId },
    });

    const buckets = await this.poolBucketRepository.find({
      where: { patientId, orgId, monthKey },
    });

    const bucketByPool = new Map(buckets.map((b) => [b.poolKey, b]));

    const pools = allocations.map((alloc) => {
      const bucket = bucketByPool.get(alloc.poolKey);
      const allocated = toNumber(alloc.monthlyAllocation);
      const remaining = bucket ? toNumber(bucket.currentBalance) : allocated;
      const used = allocated - remaining;
      return {
        poolKey: alloc.poolKey,
        allocated,
        used: Math.max(0, used),
        remaining,
      };
    });

    const totalAvailable = pools.reduce((s, p) => s + p.allocated, 0);
    const totalUsedByRg = pools.reduce((s, p) => s + p.used, 0);
    const totalAvailableForRg = totalAvailable - totalUsedByRg;

    return { pools, totalAvailable, totalUsedByRg, totalAvailableForRg };
  }

  /**
   * Upsert pool allocations for a patient. Called from client profile save.
   */
  async upsertPoolAllocations(
    patientId: string,
    orgId: string,
    allocations: Array<{ poolKey: string; monthlyAllocation: number }>,
  ): Promise<void> {
    for (const { poolKey, monthlyAllocation } of allocations) {
      const existing = await this.poolAllocationRepository.findOne({
        where: { patientId, orgId, poolKey },
      });
      if (existing) {
        existing.monthlyAllocation = monthlyAllocation;
        await this.poolAllocationRepository.save(existing);
      } else {
        await this.poolAllocationRepository.save(
          this.poolAllocationRepository.create({
            orgId,
            patientId,
            poolKey,
            monthlyAllocation,
          }),
        );
      }
    }
  }

  async logManualSetIfChanged(
    patientId: string,
    previousHours: number | null | undefined,
    newHours: number | null | undefined,
    actorUserId?: string,
  ): Promise<void> {
    const prev = previousHours == null ? null : toNumber(previousHours);
    const next = newHours == null ? null : toNumber(newHours);
    if (prev === next) return;

    const patient = await this.patientRepository.findOne({
      where: { id: patientId },
    });
    if (!patient) return;

    const before = prev ?? 0;
    const after = next ?? 0;
    const monthKey = currentMonthKey();

    const bucket = await this.getOrCreateMonthlyBucket(patient, monthKey);
    bucket.currentBalance = after;
    await this.bucketRepository.save(bucket);
    patient.availableHours = after;
    await this.patientRepository.save(patient);

    await this.recordAdjustment({
      patient,
      type: PatientHoursAdjustmentType.MANUAL_SET,
      hoursDelta: after - before,
      balanceBefore: before,
      balanceAfter: after,
      actorUserId,
      monthKey,
      note: 'Available hours updated from client profile',
    });
  }

  async logAllocatedTotalChangeIfChanged(
    patientId: string,
    previousTotal: number | null | undefined,
    newTotal: number | null | undefined,
    actorUserId?: string,
  ): Promise<void> {
    const prev = previousTotal == null ? null : toNumber(previousTotal);
    const next = newTotal == null ? null : toNumber(newTotal);
    if (prev === next) return;

    const patient = await this.patientRepository.findOne({
      where: { id: patientId },
    });
    if (!patient) return;

    const before = prev ?? 0;
    const after = next ?? 0;
    await this.recordAdjustment({
      patient,
      type: PatientHoursAdjustmentType.ALLOCATED_TOTAL_SET,
      hoursDelta: after - before,
      balanceBefore: before,
      balanceAfter: after,
      actorUserId,
      monthKey: currentMonthKey(),
      note: 'Client total allocated hours updated from client profile',
    });
  }

  async addHours(
    patientId: string,
    orgId: string,
    hours: number,
    actorUserId: string,
    note?: string,
    month?: string,
  ) {
    return this.adjustByDelta(
      patientId,
      orgId,
      hours,
      PatientHoursAdjustmentType.ADD,
      actorUserId,
      note ?? 'Hours added manually',
      month,
    );
  }

  async removeHours(
    patientId: string,
    orgId: string,
    hours: number,
    actorUserId: string,
    note?: string,
    month?: string,
  ) {
    return this.adjustByDelta(
      patientId,
      orgId,
      -hours,
      PatientHoursAdjustmentType.REMOVE,
      actorUserId,
      note ?? 'Hours removed manually',
      month,
    );
  }

  async resetHours(patientId: string, orgId: string, actorUserId: string) {
    const patient = await this.getPatientOrThrow(patientId, orgId);
    const allocation = patient.monthlyHoursAllocation;
    if (allocation == null) {
      throw new BadRequestException(
        'Monthly hours allocation is not configured for this client',
      );
    }

    const monthKey = currentMonthKey();
    const bucket = await this.getOrCreateMonthlyBucket(patient, monthKey);
    const before = toNumber(bucket.currentBalance);
    const after = toNumber(allocation);
    bucket.currentBalance = after;
    await this.bucketRepository.save(bucket);
    patient.availableHours = after;
    patient.lastHoursResetAt = new Date();
    await this.patientRepository.save(patient);

    await this.recordAdjustment({
      patient,
      type: PatientHoursAdjustmentType.RESET,
      hoursDelta: after - before,
      balanceBefore: before,
      balanceAfter: after,
      actorUserId,
      monthKey,
      note: 'Available hours reset to monthly allocation',
    });

    return successResponse(
      { availableHours: after },
      'Available hours reset successfully',
    );
  }

  /**
   * RG hours summary for a month. Remaining hours uses the month-specific
   * RG Allocated Balance (monthly bucket current_balance), which is the same
   * field deducted when DSP shifts are completed.
   */
  async getRemainingRgHoursSummary(
    patientId: string,
    orgId: string,
    month?: string,
  ): Promise<{
    month: string;
    clientTotalAllocatedHours: number;
    hoursUsed: number;
    rgAllocatedBalance: number;
  }> {
    const patient = await this.getPatientOrThrow(patientId, orgId);
    const monthKey = normalizeMonthKey(month);
    const bucket = await this.getOrCreateMonthlyBucket(patient, monthKey);
    const clientTotalAllocatedHours =
      patient.monthlyHoursAllocation != null
        ? toNumber(patient.monthlyHoursAllocation)
        : toNumber(bucket.startingBalance);
    const hoursUsed = await this.getShiftHoursUsedForMonth(
      patientId,
      orgId,
      monthKey,
    );
    const rgAllocatedBalance = toNumber(bucket.currentBalance);
    return {
      month: monthKey,
      clientTotalAllocatedHours,
      hoursUsed,
      rgAllocatedBalance,
    };
  }

  /**
   * Net billable hours consumed by shifts for a calendar month (UTC).
   * Pool rows are excluded so a 2:1 shift is not counted against both its main
   * row and its pool rows.
   */
  async getShiftHoursUsedForMonth(
    patientId: string,
    orgId: string,
    month?: string,
  ): Promise<number> {
    await this.getPatientOrThrow(patientId, orgId);
    const monthKey = normalizeMonthKey(month);
    const result = await this.adjustmentRepository
      .createQueryBuilder('adj')
      .select('COALESCE(SUM(-adj.hours_delta), 0)', 'used')
      .where('adj.patientId = :patientId', { patientId })
      .andWhere('adj.orgId = :orgId', { orgId })
      .andWhere('adj.monthKey = :monthKey', { monthKey })
      .andWhere('adj.adjustmentType = :type', {
        type: PatientHoursAdjustmentType.CLOCK_IN_DEDUCT,
      })
      .andWhere('adj.poolKey IS NULL')
      .getRawOne<{ used: string | null }>();
    return Math.max(0, toNumber(result?.used));
  }

  async getHistory(
    patientId: string,
    orgId: string,
    page = 1,
    limit = 20,
    month?: string,
  ) {
    await this.getPatientOrThrow(patientId, orgId);
    const skip = (page - 1) * limit;
    const selectedMonth = normalizeMonthKey(month);

    // Raw SQL: TypeORM cannot reliably join `users` twice (creator + dsp) in one QB.
    const countRows = await this.adjustmentRepository.query(
      `SELECT COUNT(*)::int AS total
       FROM patient_hours_adjustments adj
       WHERE adj.patient_id = $1 AND adj.org_id = $2
         AND COALESCE(adj.month_key, TO_CHAR(adj.created_at AT TIME ZONE 'UTC', 'YYYY-MM')) = $3`,
      [patientId, orgId, selectedMonth],
    );
    const total = Number(countRows[0]?.total ?? 0);

    const rows = await this.adjustmentRepository.query(
      `SELECT
         adj.id AS "id",
         adj.adjustment_type AS "adjustmentType",
         adj.hours_delta AS "hoursDelta",
         adj.balance_before AS "balanceBefore",
         adj.balance_after AS "balanceAfter",
         adj.note AS "note",
         adj.visit_id AS "visitId",
         adj.month_key AS "monthKey",
         adj.created_at AS "createdAt",
         adj.created_by AS "createdBy",
         NULLIF(TRIM(CONCAT(creator.first_name, ' ', creator.last_name)), '') AS "createdByName",
         creator.email AS "createdByEmail",
         NULLIF(TRIM(CONCAT(dsp.first_name, ' ', dsp.last_name)), '') AS "dspName",
         dsp.email AS "dspEmail"
       FROM patient_hours_adjustments adj
       LEFT JOIN visits visit ON visit.id = adj.visit_id AND visit.deleted_at IS NULL
       LEFT JOIN users dsp ON dsp.id = visit.caregiver_id AND dsp.deleted_at IS NULL
       LEFT JOIN users creator ON creator.id = adj.created_by AND creator.deleted_at IS NULL
       WHERE adj.patient_id = $1 AND adj.org_id = $2
         AND COALESCE(adj.month_key, TO_CHAR(adj.created_at AT TIME ZONE 'UTC', 'YYYY-MM')) = $3
       ORDER BY adj.created_at DESC
       LIMIT $4 OFFSET $5`,
      [patientId, orgId, selectedMonth, limit, skip],
    );

    return successResponse(
      { rows, total, page, limit, month: selectedMonth },
      'Hours history fetched',
    );
  }

  prepareCreatePayload(
    payload: Record<string, unknown>,
  ): Record<string, unknown> {
    const result = { ...payload };
    if (
      result.availableHours != null &&
      result.monthlyHoursAllocation == null
    ) {
      result.monthlyHoursAllocation = result.availableHours;
    }
    return result;
  }

  @Cron(CronExpression.EVERY_DAY_AT_1AM)
  async runMonthlyHoursResetCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.MONTHLY_HOURS_RESET,
      () => this.runMonthlyHoursReset(),
    );
  }

  async runMonthlyHoursReset(): Promise<void> {
    const monthKey = currentMonthKey();
    const BATCH_SIZE = 100;
    let offset = 0;

    // Ensure the current month bucket exists for active clients.

    while (true) {
      const patients = await this.patientRepository
        .createQueryBuilder('patient')
        .where('patient.deleted_at IS NULL')
        .orderBy('patient.id', 'ASC')
        .skip(offset)
        .take(BATCH_SIZE)
        .getMany();

      if (patients.length === 0) break;
      offset += patients.length;

      for (const patient of patients) {
        await this.getOrCreateMonthlyBucket(patient, monthKey);
      }
    }
  }

  private async adjustByDelta(
    patientId: string,
    orgId: string,
    delta: number,
    type: PatientHoursAdjustmentType,
    actorUserId: string,
    note: string,
    month?: string,
  ) {
    const monthKey = normalizeMonthKey(month);
    const patient = await this.getPatientOrThrow(patientId, orgId);
    const bucket = await this.getOrCreateMonthlyBucket(patient, monthKey);
    const before = toNumber(bucket.currentBalance);
    const after = before + delta;
    if (after < 0) {
      throw new BadRequestException('Available hours cannot go below zero');
    }

    bucket.currentBalance = after;
    await this.bucketRepository.save(bucket);
    if (monthKey === currentMonthKey()) {
      patient.availableHours = after;
      await this.patientRepository.save(patient);
    }

    await this.recordAdjustment({
      patient,
      type,
      hoursDelta: delta,
      balanceBefore: before,
      balanceAfter: after,
      actorUserId,
      monthKey,
      note,
    });

    return successResponse(
      { availableHours: after, month: monthKey },
      'Available hours updated successfully',
    );
  }

  private async getPatientOrThrow(patientId: string, orgId: string) {
    const patient = await this.patientRepository.findOne({
      where: { id: patientId, orgId },
    });
    if (!patient) {
      throw new NotFoundException('Patient not found');
    }
    return patient;
  }

  private async recordAdjustment(params: {
    patient: Patient;
    type: PatientHoursAdjustmentType;
    hoursDelta: number;
    balanceBefore: number;
    balanceAfter: number;
    actorUserId?: string;
    visitId?: string;
    note?: string;
    monthKey?: string;
  }) {
    const entry = this.adjustmentRepository.create({
      orgId: params.patient.orgId,
      patientId: params.patient.id,
      adjustmentType: params.type,
      hoursDelta: params.hoursDelta,
      balanceBefore: params.balanceBefore,
      balanceAfter: params.balanceAfter,
      note: params.note ?? null,
      visitId: params.visitId ?? null,
      createdBy: params.actorUserId ?? null,
      monthKey: params.monthKey ?? currentMonthKey(),
    });
    await this.adjustmentRepository.save(entry);
  }
}
