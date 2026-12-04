import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  OneToMany,
} from 'typeorm';

/**
 * Structured timing for care plan items (Goals, Tasks, Checklist).
 * Timing must be one of these kinds; free-text timing is never executed.
 *
 * - ONCE_PER_SHIFT: every shift.
 * - AT_SHIFT_START / AT_SHIFT_END: every shift, at the start / end of it.
 * - DAILY: once per calendar day.
 * - WEEKLY: once per week; optional `dayOfWeek` (0 = Sunday … 6 = Saturday).
 * - EVERY_X_DAYS: once every `intervalDays` days (required, integer >= 1).
 * - EVERY_N_HOURS: every `intervalHours` hours (required).
 * - N_TIMES_PER_DAY: `timesPerDay` times per day (required).
 */
export enum CarePlanFrequencyKind {
  ONCE_PER_SHIFT = 'ONCE_PER_SHIFT',
  AT_SHIFT_START = 'AT_SHIFT_START',
  AT_SHIFT_END = 'AT_SHIFT_END',
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  EVERY_X_DAYS = 'EVERY_X_DAYS',
  EVERY_N_HOURS = 'EVERY_N_HOURS',
  N_TIMES_PER_DAY = 'N_TIMES_PER_DAY',
}

export enum CarePlanDocumentLinkType {
  RISK_PLAN = 'RISK_PLAN',
  CARE_PLAN = 'CARE_PLAN',
}

export interface CarePlanDocumentRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CarePlanDocumentAnchor {
  page: number;
  rect: CarePlanDocumentRect;
}

export interface CarePlanDocumentLink {
  type: CarePlanDocumentLinkType;
  fileId?: string;
  formSubmissionId?: string;
  formFieldId?: string;
  anchor?: CarePlanDocumentAnchor;
  adminNotes?: string;
  documentTitle?: string;
}

export interface PatientSafeZone {
  id: string;
  label: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface CarePlanLabelItem {
  id: string;
  label: string;
  actionable?: boolean;
  frequencyKind?: CarePlanFrequencyKind;
  intervalHours?: number;
  timesPerDay?: number;
  /** Required when frequencyKind is EVERY_X_DAYS (integer >= 1). */
  intervalDays?: number | null;
  /** Optional for WEEKLY: 0 = Sunday … 6 = Saturday. */
  dayOfWeek?: number | null;
  commentRequired?: boolean;
  /** When true, completing the item requires a completedAt/time value. */
  timeRequired?: boolean;
  /**
   * Optional client-level override for note field help text.
   * When empty/absent, DSP UI uses company category defaults from System Settings.
   */
  commentHelpText?: string | null;
  /**
   * Optional client-level override for time field help text.
   * When empty/absent, DSP UI uses company category defaults from System Settings.
   */
  timeHelpText?: string | null;
  /** Alias for commentRequired used by admin attached-field config. */
  noteRequired?: boolean;
  /** Checklist grouping, e.g. GOALS vs CHECKLIST. */
  category?: string;
  /** Optional hex/tailwind shade for category grouping in DSP UI. */
  categoryColor?: string | null;
  /**
   * @deprecated free-text timing; never used for system execution and no
   * longer written. Existing rows may still carry it: the structured timing
   * is derived from it on read (applyLegacyCarePlanTiming) and the key is
   * dropped when the checklist is next saved.
   */
  frequency?: string;
  documentLink?: CarePlanDocumentLink;
}

@Entity({ name: 'patients' })
export class Patient {
  // ================ Note : Client = Patient ==========================
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({ type: 'varchar', nullable: true, name: 'first_name' })
  firstName: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'last_name' })
  lastName: string | null;

  @Column({ type: 'varchar', nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', name: 'primary_contact_name', nullable: true })
  primaryContactName: string | null;

  @Column({ type: 'varchar', name: 'primary_contact_phone', nullable: true })
  primaryContactPhone: string | null;

  @Column({ type: 'uuid', name: 'profile_image_file_id', nullable: true })
  profileImageFileId: string | null;

  @Column({ type: 'varchar', name: 'address', nullable: true })
  address: string | null;

  @Column({
    type: 'varchar',
    name: 'building_number',
    length: 50,
    nullable: true,
  })
  buildingNumber: string | null;

  @Column({
    type: 'varchar',
    name: 'apartment_number',
    length: 50,
    nullable: true,
  })
  apartmentNumber: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  county: string | null;

  /** Optional school name from org SystemConfig SCHOOL options. */
  @Column({ type: 'varchar', length: 150, nullable: true })
  school: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /** Admin UI: ACTIVE | INACTIVE | PENDING — align with frontend. */
  @Column({ type: 'varchar', length: 50, nullable: true })
  status: string | null;

  @Column({ type: 'boolean', name: 'evv_exception', default: false })
  evvException: boolean;

  @Column({ type: 'boolean', name: 'allow_two_to_one_care', default: false })
  allowTwoToOneCare: boolean;

  @Column({ type: 'boolean', name: 'allow_three_to_one_care', default: false })
  allowThreeToOneCare: boolean;

  @Column({ type: 'boolean', name: 'mileage_allowed', default: false })
  mileageAllowed: boolean;

  @Column({
    type: 'boolean',
    name: 'medication_support_required',
    default: false,
  })
  medicationSupportRequired: boolean;

  /** Opaque URL segment for shared medication-support access. Never expose via patient list/detail DTOs. */
  @Column({
    type: 'uuid',
    name: 'medication_support_access_token',
    nullable: true,
  })
  medicationSupportAccessToken: string | null;

  /** bcrypt hash only; never return in API responses. */
  @Column({
    type: 'varchar',
    name: 'medication_support_password_hash',
    nullable: true,
  })
  medicationSupportPasswordHash: string | null;

  @Column({
    type: 'timestamptz',
    name: 'medication_support_password_updated_at',
    nullable: true,
  })
  medicationSupportPasswordUpdatedAt: Date | null;

  @Column({
    type: 'decimal',
    name: 'patient_latitude',
    precision: 10,
    scale: 8,
    nullable: true,
  })
  patientLatitude: number | null;

  @Column({
    type: 'decimal',
    name: 'patient_longitude',
    precision: 11,
    scale: 8,
    nullable: true,
  })
  patientLongitude: number | null;

  /** Up to 5 labeled locations that union with the primary address into one geofence net. */
  @Column({ type: 'jsonb', name: 'safe_zones', nullable: true })
  safeZones: PatientSafeZone[] | null;

  @Column({ type: 'jsonb', name: 'care_plan_labels', nullable: true })
  carePlanLabels: CarePlanLabelItem[] | null;

  @Column({ type: 'jsonb', name: 'care_plan_custom_options', nullable: true })
  carePlanCustomOptions: string[] | null;

  @Column({
    type: 'decimal',
    name: 'available_hours',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  availableHours: number | null;

  /** Anchor date — available hours reset monthly on this day-of-month. */
  @Column({ type: 'date', name: 'date_of_service', nullable: true })
  dateOfService: string | null;

  /** Hours restored on each monthly reset. */
  @Column({
    type: 'decimal',
    name: 'monthly_hours_allocation',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  monthlyHoursAllocation: number | null;

  @Column({ type: 'timestamp', name: 'last_hours_reset_at', nullable: true })
  lastHoursResetAt: Date | null;

  @Column({
    type: 'decimal',
    name: 'available_miles',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  availableMiles: number | null;

  @Column({
    type: 'decimal',
    name: 'monthly_miles_allocation',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  monthlyMilesAllocation: number | null;

  @Column({ type: 'timestamptz', name: 'last_call_at', nullable: true })
  lastCallAt: Date | null;

  // ---------- Timestamps ----------
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  // ---------- Audit Tracking ----------
  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @Column({ type: 'uuid', name: 'deleted_by', nullable: true })
  deletedBy: string | null;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;

  // ---------- Relations ----------
  @OneToMany(
    () => CaregiverPatient,
    (caregiverPatient) => caregiverPatient.patient,
    { onDelete: 'CASCADE' },
  )
  caregiverPatients: CaregiverPatient[];

  @OneToMany(() => CareCoordinatorPatient, (link) => link.patient, {
    onDelete: 'CASCADE',
  })
  careCoordinatorPatients: CareCoordinatorPatient[];

  @OneToMany(() => ResponsiblePartyPatient, (link) => link.patient, {
    onDelete: 'CASCADE',
  })
  responsiblePartyPatients: ResponsiblePartyPatient[];

  @ManyToOne(() => Organization, (organization) => organization.patients, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;
}
