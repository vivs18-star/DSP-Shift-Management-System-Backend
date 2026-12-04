import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { DspApplicationSelection } from './dsp-application-selection.entity';

export enum DspApplicationStatus {
  NEW = 'NEW',
  CONVERTED = 'CONVERTED',
  ARCHIVED = 'ARCHIVED',
}

@Entity({ name: 'dsp_applications' })
export class DspApplication {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ name: 'first_name', type: 'varchar', length: 100 })
  firstName: string;

  @Column({ name: 'last_name', type: 'varchar', length: 100 })
  lastName: string;

  @Column({ type: 'varchar', length: 150 })
  email: string;

  @Column({ type: 'varchar', length: 20 })
  phone: string;

  @Column({
    name: 'address_line1',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  addressLine1: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  city: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  state: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  zip: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  county: string | null;

  @Column({ name: 'emergency_shift_coverage', type: 'boolean', default: false })
  emergencyShiftCoverage: boolean;

  @Column({ name: 'able_to_transport', type: 'boolean', default: false })
  ableToTransport: boolean;

  @Column({ name: 'has_own_vehicle', type: 'boolean', default: false })
  hasOwnVehicle: boolean;

  @Column({ name: 'medication_management', type: 'boolean', default: false })
  medicationManagement: boolean;

  @Column({ name: 'medical_equipment', type: 'boolean', default: false })
  medicalEquipment: boolean;

  @Column({ name: 'pbsp_support', type: 'boolean', default: false })
  pbspSupport: boolean;

  @Column({ name: 'ois_certification', type: 'boolean', default: false })
  oisCertification: boolean;

  @Column({ name: 'about_me', type: 'text', nullable: true })
  aboutMe: string | null;

  @Column({ name: 'other_nurse_skills', type: 'text', nullable: true })
  otherNurseSkills: string | null;

  @Column({ name: 'other_unwilling_tasks', type: 'text', nullable: true })
  otherUnwillingTasks: string | null;

  @Column({ name: 'signature_name', type: 'varchar', length: 200 })
  signatureName: string;

  @Column({ name: 'signed_at', type: 'timestamptz' })
  signedAt: Date;

  @Column({ type: 'varchar', length: 20, default: DspApplicationStatus.NEW })
  status: DspApplicationStatus;

  @Column('uuid', { name: 'created_user_id', nullable: true })
  createdUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_user_id' })
  createdUser: User | null;

  @Column({ name: 'submitter_ip', type: 'varchar', length: 45, nullable: true })
  submitterIp: string | null;

  @Column({ name: 'submitted_at', type: 'timestamptz' })
  submittedAt: Date;

  @OneToMany(() => DspApplicationSelection, (s) => s.application, {
    cascade: true,
  })
  selections: DspApplicationSelection[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
