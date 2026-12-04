import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToMany,
  ManyToMany,
  JoinTable,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
} from 'typeorm';

@Entity({ name: 'organizations' })
export class Organization {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  name: string;

  // ----------- Settings -----------

  @Column({
    name: 'geofence_tolerance',
    type: 'decimal',
    precision: 10,
    scale: 4,
    default: 328.084,
  })
  geofenceTolerance: number;

  @Column({
    name: 'geofence_tolerance_unit',
    type: 'varchar',
    length: 8,
    default: 'FEET',
  })
  geofenceToleranceUnit: string;

  @Column({
    name: 'geofence_suggestion_clock_in_count',
    type: 'int',
    default: 3,
  })
  geofenceSuggestionClockInCount: number;

  /** When the clock-in count threshold last changed — only later clock-ins count. */
  @Column({
    name: 'geofence_suggestion_cycle_started_at',
    type: 'timestamp',
    nullable: true,
  })
  geofenceSuggestionCycleStartedAt: Date | null;

  @Column({ name: 'data_retention', type: 'int' })
  dataRetention: number;

  @Column({
    name: 'clock_out_reminder_distance_value',
    type: 'decimal',
    precision: 10,
    scale: 4,
    default: 0.5,
  })
  clockOutReminderDistanceValue: number;

  @Column({
    name: 'clock_out_reminder_distance_unit',
    type: 'varchar',
    length: 8,
    default: 'MILES',
  })
  clockOutReminderDistanceUnit: string;

  @Column({
    name: 'clock_out_reminder_hours',
    type: 'decimal',
    precision: 6,
    scale: 2,
    default: 8,
  })
  clockOutReminderHours: number;

  @Column({ name: 'completed_shifts_lock_value', type: 'int', nullable: true })
  completedShiftsLockValue: number | null;

  @Column({
    name: 'completed_shifts_lock_unit',
    type: 'varchar',
    length: 16,
    nullable: true,
  })
  completedShiftsLockUnit: string | null;

  @Column({
    name: 'care_plan_renewal_enabled',
    type: 'boolean',
    default: false,
  })
  carePlanRenewalEnabled: boolean;

  @Column({ name: 'care_plan_renewal_days', type: 'int', nullable: true })
  carePlanRenewalDays: number | null;

  @Column({
    name: 'care_plan_renewal_check_time',
    type: 'varchar',
    length: 5,
    nullable: true,
  })
  carePlanRenewalCheckTime: string | null;

  @Column({
    name: 'dsp_view_block_order',
    type: 'jsonb',
    nullable: true,
  })
  dspViewBlockOrder: string[] | null;

  @Column({
    name: 'family_current_shift_notes_visible',
    type: 'boolean',
    default: true,
  })
  familyCurrentShiftNotesVisible: boolean;

  @Column({
    name: 'family_previous_shift_notes_visible',
    type: 'boolean',
    default: true,
  })
  familyPreviousShiftNotesVisible: boolean;

  @Column({
    name: 'mileage_low_balance_threshold',
    type: 'decimal',
    precision: 10,
    scale: 2,
    nullable: true,
    default: 10,
  })
  mileageLowBalanceThreshold: number | null;

  // ----------- Timestamps (Sequelize timestamps: true) -----------

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;

  // ---------- DSP Application Link ----------

  @Column({
    name: 'dsp_application_token',
    type: 'varchar',
    length: 64,
    nullable: true,
    unique: true,
  })
  dspApplicationToken: string | null;

  @Column({
    name: 'dsp_application_enabled',
    type: 'boolean',
    default: false,
  })
  dspApplicationEnabled: boolean;

  @Column({
    name: 'dsp_application_invite_email_subject',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  dspApplicationInviteEmailSubject: string | null;

  @Column({
    name: 'dsp_application_invite_email_body',
    type: 'text',
    nullable: true,
  })
  dspApplicationInviteEmailBody: string | null;

  // ---------- Audit Tracking ----------
  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;

  // ----------- Relations -----------

  // One Organization -> Many OrgUser records
  @OneToMany(() => OrgUser, (orgUser) => orgUser.organization)
  orgUsers: OrgUser[];

  // Many-to-Many with users via org_users pivot table
  @ManyToMany(() => User, (user) => user.organizations)
  @JoinTable({
    name: 'org_users',
    joinColumn: { name: 'org_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'user_id', referencedColumnName: 'id' },
  })
  users: User[];
  @OneToMany(() => Patient, (patient) => patient.organization)
  patients: Patient[];
}
