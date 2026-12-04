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

@Entity({ name: 'responsible_party_patient' })
export class ResponsiblePartyPatient {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'patient_id' })
  clientId: string;

  @Column('uuid', { name: 'user_id' })
  userId: string;

  /** Stored only in v1 — no field-level gating yet. */
  @Column({
    name: 'access_to_sensitive_information',
    type: 'boolean',
    default: false,
  })
  accessToSensitiveInformation: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;

  @Column({ type: 'uuid', name: 'deleted_by', nullable: true })
  deletedBy: string | null;

  @ManyToOne(() => Patient, (patient) => patient.responsiblePartyPatients, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;

  @ManyToOne(() => User, (user) => user.responsiblePartyPatients, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  responsibleParty: User;
}
