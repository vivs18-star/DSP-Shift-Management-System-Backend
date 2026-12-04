import { Patient } from '@modules/patient/entities/patient.entity';
import { CareCoordinator } from './care-coordinator.entity';

import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** Uniqueness of active (care_coordinator_id, patient_id) is enforced by DB partial unique index. */
@Entity({ name: 'care_coordinator_patients' })
export class CareCoordinatorPatient {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'care_coordinator_id' })
  careCoordinatorId: string;

  @ManyToOne(() => CareCoordinator, (cc) => cc.patientLinks, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'care_coordinator_id' })
  careCoordinator: CareCoordinator;

  @Column('uuid', { name: 'patient_id' })
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;

  @Column({ type: 'uuid', name: 'deleted_by', nullable: true })
  deletedBy: string | null;
}
