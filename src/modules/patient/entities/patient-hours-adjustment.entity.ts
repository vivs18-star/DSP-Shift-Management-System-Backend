import { Patient } from './patient.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { PatientHoursAdjustmentType } from '../patient-hours.types';

@Entity({ name: 'patient_hours_adjustments' })
export class PatientHoursAdjustment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'patient_id' })
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;

  @Column({ type: 'varchar', length: 32, name: 'adjustment_type' })
  adjustmentType: PatientHoursAdjustmentType;

  @Column({
    type: 'decimal',
    name: 'hours_delta',
    precision: 10,
    scale: 2,
    default: 0,
  })
  hoursDelta: number;

  @Column({
    type: 'decimal',
    name: 'balance_before',
    precision: 10,
    scale: 2,
  })
  balanceBefore: number;

  @Column({
    type: 'decimal',
    name: 'balance_after',
    precision: 10,
    scale: 2,
  })
  balanceAfter: number;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  /** YYYY-MM (UTC) bucket key used for month-by-month tracking. */
  @Column({ type: 'varchar', length: 7, name: 'month_key', nullable: true })
  monthKey: string | null;

  /** Hours pool this adjustment applies to (e.g. ONE_TO_ONE, TWO_TO_ONE). */
  @Column({ type: 'varchar', length: 30, name: 'pool_key', nullable: true })
  poolKey: string | null;

  /**
   * Set when a deduction is reversed, so the row leaves the partial unique
   * index that keeps one active clock-in deduction per visit. The row itself is
   * never deleted; a compensating entry is written alongside it.
   */
  @Column({ type: 'timestamptz', name: 'reversed_at', nullable: true })
  reversedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
