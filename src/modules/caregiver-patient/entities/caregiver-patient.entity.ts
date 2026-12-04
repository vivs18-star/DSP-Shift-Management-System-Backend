import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  DeleteDateColumn,
} from 'typeorm';

@Entity({ name: 'caregiver_patient' })
export class CaregiverPatient {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'patient_id' })
  clientId: string;

  @Column('uuid', { name: 'user_id' })
  userId: string;

  /** DSP lives in the client's home. Only meaningful while this assignment exists. */
  @Column({ name: 'lives_with_client', type: 'boolean', default: false })
  livesWithClient: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;

  @Column({ type: 'uuid', name: 'deleted_by', nullable: true })
  deletedBy: string | null;

  @ManyToOne(() => Patient, (patient) => patient.caregiverPatients, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;

  @ManyToOne(() => User, (user) => user.caregiverPatients, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  dsp: User;
}
