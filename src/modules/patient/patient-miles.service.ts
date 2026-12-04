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
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Patient } from './entities/patient.entity';
import { PatientMilesAdjustment } from './entities/patient-miles-adjustment.entity';
import { PatientMilesAdjustmentType } from './patient-miles.types';
import { PatientMilesMonthlyBucket } from './entities/patient-miles-monthly-bucket.entity';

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
export class PatientMilesService {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(PatientMilesAdjustment)
    private readonly adjustmentRepository: Repository<PatientMilesAdjustment>,
    @InjectRepository(PatientMilesMonthlyBucket)
    private readonly bucketRepository: Repository<PatientMilesMonthlyBucket>,
    private readonly dataSource: DataSource,
  ) {}

  private async getOrCreateMonthlyBucket(
    patient: Patient,
    monthKey: string,
  ): Promise<PatientMilesMonthlyBucket> {
    let bucket = await this.bucketRepository.findOne({
      where: { patientId: patient.id, monthKey },
    });
    if (bucket) return bucket;

    const initialBalance =
      patient.monthlyMilesAllocation == null
        ? toNumber(patient.availableMiles)
        : toNumber(patient.monthlyMilesAllocation);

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
    availableMiles: number;
    monthlyMilesAllocation: number | null;
  }> {
    const patient = await this.getPatientOrThrow(patientId, orgId);
    const selectedMonth = normalizeMonthKey(month);
    const bucket = await this.getOrCreateMonthlyBucket(patient, selectedMonth);
    return {
      month: selectedMonth,
      availableMiles: toNumber(bucket.currentBalance),
      monthlyMilesAllocation:
        patient.monthlyMilesAllocation == null
          ? null
          : toNumber(patient.monthlyMilesAllocation),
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
      'Available miles balance fetched',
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
    return summary.availableMiles;
  }

  async hasMileageDeductionForVisit(visitId: string): Promise<boolean> {
    const deduction = await this.adjustmentRepository
      .createQueryBuilder('adjustment')
      .where('adjustment.visit_id = :visitId', { visitId })
      .andWhere('adjustment.adjustment_type = :type', {
        type: PatientMilesAdjustmentType.MILEAGE_DEDUCT,
      })
      .andWhere('adjustment.miles_delta < 0')
      .getOne();
    return deduction != null;
  }

  /** Returns the net miles deducted for a visit (positive number). */
  async getNetDeductionForVisit(visitId: string): Promise<number> {
    const result = await this.adjustmentRepository
      .createQueryBuilder('adj')
      .select('SUM(adj.miles_delta)', 'total')
      .where('adj.visit_id = :visitId', { visitId })
      .andWhere('adj.adjustment_type IN (:...types)', {
        types: [
          PatientMilesAdjustmentType.MILEAGE_DEDUCT,
          PatientMilesAdjustmentType.MILEAGE_REFUND,
        ],
      })
      .getRawOne<{ total: string | null }>();
    return Math.max(0, -toNumber(result?.total));
  }

  async applyMileageDeduction(
    patientId: string,
    milesToSubtract: number,
    visitId: string,
    actorUserId?: string,
    month?: string,
  ): Promise<void> {
    if (milesToSubtract <= 0) return;

    await this.dataSource.transaction(async (manager) => {
      await this.applyMileageDeductionWithManager(
        manager,
        patientId,
        milesToSubtract,
        visitId,
        actorUserId,
        month,
      );
    });
  }

  /**
   * Same as applyMileageDeduction, inside the caller's transaction, so a
   * clock-out can commit COMPLETED and the mileage deduction together. Throws
   * (and so rolls the caller back) when the miles exceed the balance. Rows are
   * locked Patient -> bucket, matching the hours ledger.
   */
  async applyMileageDeductionWithManager(
    manager: EntityManager,
    patientId: string,
    milesToSubtract: number,
    visitId: string,
    actorUserId?: string,
    month?: string,
  ): Promise<boolean> {
    if (milesToSubtract <= 0) return false;
    const monthKey = normalizeMonthKey(month);

    {
      const patient = await manager.findOne(Patient, {
        where: { id: patientId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!patient) return false;
      const bucketRepo = manager.getRepository(PatientMilesMonthlyBucket);
      let bucket = await bucketRepo.findOne({
        where: { patientId, monthKey },
        lock: { mode: 'pessimistic_write' },
      });
      if (!bucket) {
        const initialBalance =
          patient.monthlyMilesAllocation == null
            ? toNumber(patient.availableMiles)
            : toNumber(patient.monthlyMilesAllocation);
        bucket = bucketRepo.create({
          orgId: patient.orgId,
          patientId,
          monthKey,
          startingBalance: initialBalance,
          currentBalance: initialBalance,
        });
      }
      const before = toNumber(bucket.currentBalance);
      const after = before - milesToSubtract;
      if (after < 0) {
        throw new BadRequestException(
          `Cannot submit shift: mileage (${milesToSubtract.toFixed(2)}) exceeds available miles (${before.toFixed(2)}).`,
        );
      }
      bucket.currentBalance = after;
      await bucketRepo.save(bucket);
      if (monthKey === currentMonthKey()) {
        patient.availableMiles = after;
        await manager.save(Patient, patient);
      }

      const entry = manager.create(PatientMilesAdjustment, {
        orgId: patient.orgId,
        patientId,
        adjustmentType: PatientMilesAdjustmentType.MILEAGE_DEDUCT,
        milesDelta: -milesToSubtract,
        balanceBefore: before,
        balanceAfter: after,
        visitId,
        createdBy: actorUserId ?? null,
        monthKey,
        note: 'Mileage deducted on shift clock-out',
      });
      await manager.save(PatientMilesAdjustment, entry);

      await manager.query(
        `UPDATE visits SET mileage_subtracted = true WHERE id = $1`,
        [visitId],
      );
    }
    return true;
  }

  async refundMileageDeduction(
    patientId: string,
    milesToRefund: number,
    visitId: string,
    actorUserId?: string,
    month?: string,
  ): Promise<void> {
    if (milesToRefund <= 0) return;
    const monthKey = normalizeMonthKey(month);

    await this.dataSource.transaction(async (manager) => {
      const patient = await manager.findOne(Patient, {
        where: { id: patientId },
      });
      if (!patient) return;
      const bucketRepo = manager.getRepository(PatientMilesMonthlyBucket);
      let bucket = await bucketRepo.findOne({
        where: { patientId, monthKey },
      });
      if (!bucket) {
        const initialBalance =
          patient.monthlyMilesAllocation == null
            ? toNumber(patient.availableMiles)
            : toNumber(patient.monthlyMilesAllocation);
        bucket = bucketRepo.create({
          orgId: patient.orgId,
          patientId,
          monthKey,
          startingBalance: initialBalance,
          currentBalance: initialBalance,
        });
      }
      const before = toNumber(bucket.currentBalance);
      const after = before + milesToRefund;
      bucket.currentBalance = after;
      await bucketRepo.save(bucket);
      if (monthKey === currentMonthKey()) {
        patient.availableMiles = after;
        await manager.save(Patient, patient);
      }

      const entry = manager.create(PatientMilesAdjustment, {
        orgId: patient.orgId,
        patientId,
        adjustmentType: PatientMilesAdjustmentType.MILEAGE_REFUND,
        milesDelta: milesToRefund,
        balanceBefore: before,
        balanceAfter: after,
        visitId,
        createdBy: actorUserId ?? null,
        monthKey,
        note: 'Mileage refunded — claim rejected or shift reverted',
      });
      await manager.save(PatientMilesAdjustment, entry);
    });
  }

  async adjustMileageDeductionDelta(
    patientId: string,
    previousMiles: number,
    newMiles: number,
    visitId: string,
    actorUserId?: string,
    month?: string,
  ): Promise<void> {
    const delta = newMiles - previousMiles;
    if (delta === 0) return;
    if (delta > 0) {
      await this.applyMileageDeduction(
        patientId,
        delta,
        visitId,
        actorUserId,
        month,
      );
      return;
    }
    await this.refundMileageDeduction(
      patientId,
      Math.abs(delta),
      visitId,
      actorUserId,
      month,
    );
  }

  async logManualSetIfChanged(
    patientId: string,
    previousMiles: number | null | undefined,
    newMiles: number | null | undefined,
    actorUserId?: string,
  ): Promise<void> {
    const prev = previousMiles == null ? null : toNumber(previousMiles);
    const next = newMiles == null ? null : toNumber(newMiles);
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
    patient.availableMiles = after;
    await this.patientRepository.save(patient);

    await this.recordAdjustment({
      patient,
      type: PatientMilesAdjustmentType.MANUAL_SET,
      milesDelta: after - before,
      balanceBefore: before,
      balanceAfter: after,
      actorUserId,
      monthKey,
      note: 'Available miles updated from client profile',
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
      type: PatientMilesAdjustmentType.ALLOCATED_TOTAL_SET,
      milesDelta: after - before,
      balanceBefore: before,
      balanceAfter: after,
      actorUserId,
      monthKey: currentMonthKey(),
      note: 'Monthly miles allocation updated from client profile',
    });
  }

  async addMiles(
    patientId: string,
    orgId: string,
    miles: number,
    actorUserId: string,
    note?: string,
    month?: string,
  ) {
    return this.adjustByDelta(
      patientId,
      orgId,
      miles,
      PatientMilesAdjustmentType.ADD,
      actorUserId,
      note ?? 'Miles added manually',
      month,
    );
  }

  async removeMiles(
    patientId: string,
    orgId: string,
    miles: number,
    actorUserId: string,
    note?: string,
    month?: string,
  ) {
    return this.adjustByDelta(
      patientId,
      orgId,
      -miles,
      PatientMilesAdjustmentType.REMOVE,
      actorUserId,
      note ?? 'Miles removed manually',
      month,
    );
  }

  async resetMiles(patientId: string, orgId: string, actorUserId: string) {
    const patient = await this.getPatientOrThrow(patientId, orgId);
    const allocation = patient.monthlyMilesAllocation;
    if (allocation == null) {
      throw new BadRequestException(
        'Monthly miles allocation is not configured for this client',
      );
    }

    const monthKey = currentMonthKey();
    const bucket = await this.getOrCreateMonthlyBucket(patient, monthKey);
    const before = toNumber(bucket.currentBalance);
    const after = toNumber(allocation);
    bucket.currentBalance = after;
    await this.bucketRepository.save(bucket);
    patient.availableMiles = after;
    await this.patientRepository.save(patient);

    await this.recordAdjustment({
      patient,
      type: PatientMilesAdjustmentType.RESET,
      milesDelta: after - before,
      balanceBefore: before,
      balanceAfter: after,
      actorUserId,
      monthKey,
      note: 'Available miles reset to monthly allocation',
    });

    return successResponse(
      { availableMiles: after },
      'Available miles reset successfully',
    );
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

    const countRows = await this.adjustmentRepository.query(
      `SELECT COUNT(*)::int AS total
       FROM patient_miles_adjustments adj
       WHERE adj.patient_id = $1 AND adj.org_id = $2
         AND COALESCE(adj.month_key, TO_CHAR(adj.created_at AT TIME ZONE 'UTC', 'YYYY-MM')) = $3`,
      [patientId, orgId, selectedMonth],
    );
    const total = Number(countRows[0]?.total ?? 0);

    const rows = await this.adjustmentRepository.query(
      `SELECT
         adj.id AS "id",
         adj.adjustment_type AS "adjustmentType",
         adj.miles_delta AS "milesDelta",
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
       FROM patient_miles_adjustments adj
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
      'Miles history fetched',
    );
  }

  prepareCreatePayload(
    payload: Record<string, unknown>,
  ): Record<string, unknown> {
    const result = { ...payload };
    if (
      result.availableMiles != null &&
      result.monthlyMilesAllocation == null
    ) {
      result.monthlyMilesAllocation = result.availableMiles;
    }
    return result;
  }

  @Cron(CronExpression.EVERY_DAY_AT_1AM)
  async runMonthlyMilesResetCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.MONTHLY_MILES_RESET,
      () => this.runMonthlyMilesReset(),
    );
  }

  async runMonthlyMilesReset(): Promise<void> {
    const monthKey = currentMonthKey();
    const BATCH_SIZE = 100;
    let offset = 0;

    while (true) {
      const patients = await this.patientRepository
        .createQueryBuilder('patient')
        .where('patient.deleted_at IS NULL')
        .andWhere('patient.mileage_allowed = true')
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
    type: PatientMilesAdjustmentType,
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
      throw new BadRequestException('Available miles cannot go below zero');
    }

    bucket.currentBalance = after;
    await this.bucketRepository.save(bucket);
    if (monthKey === currentMonthKey()) {
      patient.availableMiles = after;
      await this.patientRepository.save(patient);
    }

    await this.recordAdjustment({
      patient,
      type,
      milesDelta: delta,
      balanceBefore: before,
      balanceAfter: after,
      actorUserId,
      monthKey,
      note,
    });

    return successResponse(
      { availableMiles: after, month: monthKey },
      'Available miles updated successfully',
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
    type: PatientMilesAdjustmentType;
    milesDelta: number;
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
      milesDelta: params.milesDelta,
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
