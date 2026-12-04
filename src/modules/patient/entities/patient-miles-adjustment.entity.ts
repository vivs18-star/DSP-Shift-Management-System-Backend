import { Patient } from './patient.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { PatientMilesAdjustmentType } from '../patient-miles.types';

@Entity({ name: 'patient_miles_adjustments' })
export class PatientMilesAdjustment {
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
  adjustmentType: PatientMilesAdjustmentType;

  @Column({
    type: 'decimal',
    name: 'miles_delta',
    precision: 10,
    scale: 2,
    default: 0,
  })
  milesDelta: number;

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

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
