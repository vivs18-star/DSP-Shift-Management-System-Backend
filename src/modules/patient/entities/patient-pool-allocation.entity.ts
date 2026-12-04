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

@Entity({ name: 'patient_pool_allocations' })
@Unique('UQ_patient_pool_allocation_patient_pool', ['patientId', 'poolKey'])
export class PatientPoolAllocation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'patient_id' })
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;

  /** Stable pool key matching SystemConfig HOURS_POOL metadata.key */
  @Column({ type: 'varchar', length: 30, name: 'pool_key' })
  poolKey: string;

  @Column({
    type: 'decimal',
    name: 'monthly_allocation',
    precision: 10,
    scale: 2,
    default: 0,
  })
  monthlyAllocation: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
