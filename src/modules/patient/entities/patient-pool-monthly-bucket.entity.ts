import { Patient } from './patient.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'patient_pool_monthly_buckets' })
@Unique('UQ_patient_pool_monthly_bucket_patient_pool_month', [
  'patientId',
  'poolKey',
  'monthKey',
])
export class PatientPoolMonthlyBucket {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'patient_id' })
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;

  @Column({ type: 'varchar', length: 30, name: 'pool_key' })
  poolKey: string;

  /** YYYY-MM (UTC) */
  @Column({ type: 'varchar', length: 7, name: 'month_key' })
  monthKey: string;

  @Column({
    type: 'decimal',
    name: 'starting_balance',
    precision: 10,
    scale: 2,
  })
  startingBalance: number;

  @Column({
    type: 'decimal',
    name: 'current_balance',
    precision: 10,
    scale: 2,
  })
  currentBalance: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
