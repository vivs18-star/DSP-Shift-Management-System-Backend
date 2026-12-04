import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

export enum MedicationSignerRole {
  FAMILY = 'FAMILY',
  INTERNAL_DSP = 'INTERNAL_DSP',
  EXTERNAL_DSP = 'EXTERNAL_DSP',
}

@Entity({ name: 'medication_log_entries' })
export class MedicationLogEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'patient_id' })
  patientId: string;

  @Column({ type: 'date', name: 'log_date' })
  logDate: string;

  @Column({ type: 'varchar', length: 500, name: 'medication_given' })
  medicationGiven: string;

  @Column({ type: 'varchar', length: 250, name: 'dosage_given' })
  dosageGiven: string;

  @Column({ type: 'varchar', length: 50, name: 'time_given' })
  timeGiven: string;

  @Column({ type: 'varchar', length: 250, name: 'by_name' })
  byName: string;

  @Column({ type: 'varchar', length: 250, name: 'signer_name' })
  signerName: string;

  @Column({ type: 'varchar', length: 50, name: 'signer_role' })
  signerRole: MedicationSignerRole;

  @Column({ type: 'varchar', length: 50, name: 'signer_phone', nullable: true })
  signerPhone: string | null;

  @Column({ type: 'text', name: 'signature', nullable: true })
  signature: string | null;

  @Column({ type: 'boolean', name: 'is_sign_off', default: false })
  isSignOff: boolean;

  @Column({ type: 'timestamptz', name: 'voided_at', nullable: true })
  voidedAt: Date | null;

  @Column('uuid', { name: 'voided_by', nullable: true })
  voidedBy: string | null;

  @Column({ type: 'varchar', length: 500, name: 'void_reason', nullable: true })
  voidReason: string | null;

  /** Staff actor who created the entry; null for shared-link (public) entries. */
  @Column('uuid', { name: 'created_by_user_id', nullable: true })
  createdByUserId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;
}
