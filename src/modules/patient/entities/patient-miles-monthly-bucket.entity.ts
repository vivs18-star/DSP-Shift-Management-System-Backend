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

@Entity({ name: 'patient_miles_monthly_buckets' })
@Unique('UQ_patient_miles_monthly_bucket_patient_month', [
  'patientId',
  'monthKey',
])
export class PatientMilesMonthlyBucket {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'patient_id' })
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;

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
