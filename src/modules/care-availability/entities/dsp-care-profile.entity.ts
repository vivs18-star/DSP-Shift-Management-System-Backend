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
import { User } from '@modules/user/entities/user.entity';
import { DspCareSelection } from './dsp-care-selection.entity';

@Entity({ name: 'dsp_care_profiles' })
export class DspCareProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'user_id', unique: true })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ name: 'accepting_new_clients', type: 'boolean', default: false })
  acceptingNewClients: boolean;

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

  @OneToMany(() => DspCareSelection, (selection) => selection.profile)
  selections: DspCareSelection[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
