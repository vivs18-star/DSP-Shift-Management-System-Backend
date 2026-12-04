import { UserStatus } from '@common/constants';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { Exclude } from 'class-transformer';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  ManyToMany,
  OneToMany,
  JoinTable,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
} from 'typeorm';

export enum AuthProvider {
  EMAIL = 'EMAIL',
  GOOGLE = 'GOOGLE',
  FACEBOOK = 'FACEBOOK',
  GITHUB = 'GITHUB',
  TWITTER = 'TWITTER',
}

@Entity({ name: 'users' })
export class User {
  // ================ Note : User = DSP, Care Coordinator, or Admin ==========================
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100, name: 'first_name' })
  firstName: string;

  @Column({ type: 'varchar', length: 100, name: 'last_name' })
  lastName: string;

  @Column({ type: 'varchar', length: 150 })
  email: string;

  @Column({ type: 'varchar', length: 20, nullable: false })
  phone: string;

  @Column({ type: 'boolean', name: 'allow_one_to_two_care', default: false })
  allowOneToTwoCare: boolean;

  @Column({ type: 'varchar', nullable: true })
  address: string | null;

  @Column({ type: 'varchar', nullable: true })
  city: string | null;

  @Column({ type: 'varchar', name: 'zip_code', nullable: true })
  zipCode: string | null;

  @Column({ type: 'text', nullable: true })
  state: string | null;

  @Column({ type: 'text', nullable: true })
  county: string | null;

  @Column({ type: 'jsonb', nullable: true, name: 'state_counties' })
  stateCounties: { state: string; counties: string[] }[] | null;

  @Exclude()
  @Column({ type: 'varchar', nullable: true, select: false })
  password: string;

  @Column('uuid', { name: 'role_id' })
  roleId: string;

  @Column({
    type: 'enum',
    enum: UserStatus,
    default: UserStatus.ACTIVE,
  })
  status: UserStatus;

  @Column({
    type: 'enum',
    enum: AuthProvider,
    default: AuthProvider.EMAIL,
    name: 'auth_provider',
  })
  authProvider: AuthProvider;

  @Exclude()
  @Column({
    type: 'varchar',
    name: 'reset_pass_token',
    nullable: true,
    select: false,
  })
  resetPassToken: string | null;

  @Exclude()
  @Column({
    type: 'varchar',
    name: 'login_otp_token',
    nullable: true,
    select: false,
  })
  loginOtpToken: string | null;

  @Column({
    type: 'int',
    name: 'reset_otp_failed_attempts',
    default: 0,
  })
  resetOtpFailedAttempts: number;

  @Column({
    type: 'timestamptz',
    name: 'reset_otp_lock_until',
    nullable: true,
  })
  resetOtpLockUntil: Date | null;

  @Column({
    type: 'int',
    name: 'login_otp_failed_attempts',
    default: 0,
  })
  loginOtpFailedAttempts: number;

  @Column({
    type: 'timestamptz',
    name: 'login_otp_lock_until',
    nullable: true,
  })
  loginOtpLockUntil: Date | null;

  @Column({
    type: 'boolean',
    name: 'two_factor_enabled',
    default: false,
  })
  twoFactorEnabled: boolean;

  @Column({
    type: 'boolean',
    name: 'must_change_password',
    default: false,
  })
  mustChangePassword: boolean;

  @Column({ type: 'uuid', name: 'profile_image_file_id', nullable: true })
  profileImageFileId: string | null;

  @Column({
    type: 'varchar',
    length: 5,
    name: 'preferred_language',
    default: 'en',
  })
  preferredLanguage: string;

  @Column({ type: 'varchar', name: 'preferred_timezone', nullable: true })
  preferredTimezone: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  gender: string | null;

  @Column({ type: 'date', name: 'date_of_birth', nullable: true })
  dateOfBirth: string | null;

  /** Store-only channel preference: email | text | phone_call */
  @Column({
    type: 'varchar',
    length: 20,
    name: 'preferred_communication_method',
    nullable: true,
  })
  preferredCommunicationMethod: string | null;

  @Column({ type: 'smallint', name: 'ui_scale_desktop', nullable: true })
  uiScaleDesktop: number | null;

  @Column({ type: 'smallint', name: 'ui_scale_mobile', nullable: true })
  uiScaleMobile: number | null;

  @Column({
    type: 'timestamptz',
    name: 'welcome_preferences_completed_at',
    nullable: true,
  })
  welcomePreferencesCompletedAt: Date | null;

  // ---------- Timestamps ----------
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  /** When the user completed email invite / account activation (set password). */
  @Column({ type: 'timestamp', name: 'activated_at', nullable: true })
  activatedAt: Date | null;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date;

  // ---------- Audit Tracking ----------
  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @Column({ type: 'uuid', name: 'deleted_by', nullable: true })
  deletedBy: string | null;

  // ---------- Relations ----------
  @ManyToOne(() => Role, (role) => role.users, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'role_id' })
  role: Role;

  @OneToMany(() => OrgUser, (orgUser) => orgUser.user)
  userOrgs: OrgUser[]; // Change this to `userOrgs`

  @OneToMany(() => CaregiverPatient, (caregiverPatient) => caregiverPatient.dsp)
  caregiverPatients: CaregiverPatient[];

  @OneToMany(() => ResponsiblePartyPatient, (link) => link.responsibleParty)
  responsiblePartyPatients: ResponsiblePartyPatient[];

  @ManyToMany(() => Organization, (org) => org.users)
  @JoinTable({
    name: 'org_users',
    joinColumn: { name: 'user_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'org_id', referencedColumnName: 'id' },
  })
  organizations: Organization[];
}
