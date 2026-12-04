import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  OneToMany,
} from 'typeorm';
import { VisitTrackingLog } from '@modules/visit-tracking-logs/entity/visit-tracking-logs.entity';
import { VisitBreakInterval } from './visit-break-interval.entity';
import { CareSession } from './care-session.entity';

export enum DocumentationStatus {
  COMPLETE = 'COMPLETE',
  INCOMPLETE = 'INCOMPLETE',
}

export enum AiValidationStatus {
  PENDING = 'PENDING',
  PASSED = 'PASSED',
  FAILED = 'FAILED',
  BYPASSED = 'BYPASSED',
  ERROR = 'ERROR',
}

export enum MileageReviewStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum eXPRESServiceClassification {
  NA = 'NA',
  ZC = 'ZC',
  ZE = 'ZE',
  R3 = 'R3',
  RB = 'RB',
}

export enum eXPRESMileageClassification {
  WE = 'WE',
  WD = 'WD',
}

@Entity({ name: 'visits' })
export class Visit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // ------------------------------
  // ORG RELATION
  // ------------------------------
  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  // ------------------------------
  // DSP (field caregiver_id in DB)
  // ------------------------------
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'caregiver_id' })
  dsp: User;

  @Column('uuid', { name: 'caregiver_id' })
  dspId: string;

  // ------------------------------
  // PATIENT RELATION
  // ------------------------------
  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;

  @Column('uuid', { name: 'patient_id' })
  clientId: string;

  /** Device-generated id for offline-created visits; unique per DSP so retried uploads update instead of duplicating. */
  @Column('uuid', { name: 'client_visit_id', nullable: true })
  clientVisitId: string | null;

  @OneToMany(() => VisitTrackingLog, (log) => log.visit)
  shiftLogHistory: VisitTrackingLog[];

  @OneToMany(() => VisitBreakInterval, (interval) => interval.visit)
  breakIntervals: VisitBreakInterval[];

  @Column({ type: 'timestamp', name: 'started_at', nullable: true })
  startedAt: Date;

  @Column({ type: 'timestamp', name: 'ended_at', nullable: true })
  endedAt: Date;

  @Column({ type: 'timestamp', name: 'ended_at_edited_at', nullable: true })
  endedAtEditedAt: Date | null;

  @Column({ type: 'timestamp', name: 'submitted_at', nullable: true })
  submittedAt: Date;

  @Column({
    type: 'varchar',
    name: 'service_type',
    length: 100,
    nullable: true,
  })
  serviceType: string;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ type: 'text', nullable: true })
  address: string;

  @Column({
    type: 'decimal',
    name: 'latitude',
    precision: 10,
    scale: 8,
    nullable: true,
  })
  latitude: number;

  // Longitude spans -180..180, so it needs 3 integer digits (unlike latitude).
  @Column({
    type: 'decimal',
    name: 'longitude',
    precision: 11,
    scale: 8,
    nullable: true,
  })
  longitude: number;

  @Column({
    type: 'numeric',
    name: 'gps_accuracy',
    nullable: true,
  })
  gpsAccuracy: number;

  @Column({
    type: 'boolean',
    default: false,
  })
  draft: boolean;

  @Column({
    type: 'varchar',
    name: 'status',
    nullable: true,
  })
  status: string;

  @Column({ type: 'boolean', nullable: true })
  attestation: boolean;

  @Column({ type: 'varchar', name: 'attestation_name', nullable: true })
  attestationName: string;

  @Column({
    type: 'boolean',
    name: 'client_present',
    nullable: true,
    default: false,
  })
  clientPresent: boolean;

  @Column({ type: 'text', name: 'client_present_note', nullable: true })
  clientPresentNote: string | null;

  @Column({
    type: 'boolean',
    name: 'follow_up',
    nullable: true,
    default: false,
  })
  followUp: boolean;

  @Column({ type: 'text', name: 'follow_up_note', nullable: true })
  followUpNote: string | null;

  @Column({
    type: 'boolean',
    name: 'medication_reviewed',
    nullable: true,
    default: false,
  })
  medicationReviewed: boolean;

  @Column({ type: 'text', name: 'medication_reviewed_note', nullable: true })
  medicationReviewedNote: string | null;

  @Column({
    type: 'boolean',
    name: 'medication_support_provided',
    default: false,
  })
  medicationSupportProvided: boolean;

  @Column({
    type: 'boolean',
    name: 'safety_check',
    nullable: true,
    default: false,
  })
  safetyCheck: boolean;

  @Column({ type: 'text', name: 'safety_check_note', nullable: true })
  safetyCheckNote: string | null;

  @Column({ type: 'text', array: true, name: 'file_paths', nullable: true })
  filePaths: string[];

  @Column({ type: 'text', name: 'signature', nullable: true })
  signature: string;

  @Column({ type: 'int', default: 0 })
  runningAlertCount: number;

  @Column({
    type: 'timestamp',
    name: 'clock_out_reminder_sent_at',
    nullable: true,
  })
  clockOutReminderSentAt: Date | null;

  @Column({ type: 'timestamp', name: 'scheduled_start_at', nullable: true })
  scheduledStartAt: Date | null;

  @Column({ type: 'timestamp', name: 'scheduled_end_at', nullable: true })
  scheduledEndAt: Date | null;

  @Column({ type: 'date', name: 'date_of_service', nullable: true })
  dateOfService: Date | null;

  @Column({ type: 'timestamp', name: 'activated_at', nullable: true })
  activatedAt: Date;

  @Column({ type: 'int', name: 'queue_position', nullable: true })
  queuePosition: number;
  @Column({
    type: 'boolean',
    name: 'hours_subtracted',
    default: false,
  })
  hoursSubtracted: boolean;

  /**
   * Why the stuck-hours reconciler last failed on this visit, or null if it
   * never has. Such visits are retried only once the batch has room, so one
   * permanently-failing visit cannot starve the queue behind it. Cleared as
   * soon as a deduction succeeds.
   */
  @Column({
    type: 'text',
    name: 'hours_reconcile_skip_reason',
    nullable: true,
  })
  hoursReconcileSkipReason: string | null;

  /**
   * MED-BUG-03: when the stuck-hours reconciler last tried this visit. Failed
   * visits are retried oldest-attempt first, so the reconciler pages through
   * every failure instead of retrying the same 50 rows each hour.
   */
  @Column({
    type: 'timestamp',
    name: 'last_reconcile_attempt_at',
    nullable: true,
  })
  lastReconcileAttemptAt: Date | null;

  @Column({
    type: 'boolean',
    name: 'mileage_subtracted',
    default: false,
  })
  mileageSubtracted: boolean;

  @Column({
    type: 'jsonb',
    name: 'care_plan_checklist_completion',
    nullable: true,
  })
  carePlanChecklistCompletion: Record<
    string,
    { checked: boolean; completedAt: string | null }
  > | null;

  @Column({
    type: 'varchar',
    name: 'documentation_status',
    length: 20,
    default: DocumentationStatus.COMPLETE,
  })
  documentationStatus: DocumentationStatus;

  @Column({
    type: 'timestamp',
    name: 'documentation_incomplete_at',
    nullable: true,
  })
  documentationIncompleteAt: Date | null;

  @Column({ type: 'timestamp', name: 'rejected_at', nullable: true })
  rejectedAt: Date | null;

  @Column({ type: 'uuid', name: 'rejected_by', nullable: true })
  rejectedBy: string | null;

  @Column({ type: 'text', name: 'rejection_reason', nullable: true })
  rejectionReason: string | null;

  @Column({ name: 'has_time_overlap', type: 'boolean', default: false })
  hasTimeOverlap: boolean;

  /** True when the DSP submitted the shift via manual Add Time Entry (not live clock-in). */
  @Column({
    type: 'boolean',
    name: 'is_manual_time_entry',
    default: false,
  })
  isManualTimeEntry: boolean;

  /** True when the whole shift is Admin Time (Unity Admin clock-in). */
  @Column({
    type: 'boolean',
    name: 'is_admin_only',
    default: false,
  })
  isAdminOnly: boolean;

  /** Required on complete when the shift includes any Admin Time. */
  @Column({ type: 'text', name: 'admin_time_reason', nullable: true })
  adminTimeReason: string | null;

  @Column('uuid', { name: 'handoff_source_visit_id', nullable: true })
  handoffSourceVisitId: string | null;

  @Column('uuid', { name: 'care_session_id', nullable: true })
  careSessionId: string | null;

  @ManyToOne(() => CareSession, (s) => s.visits, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'care_session_id' })
  careSession: CareSession | null;

  @Column('uuid', { name: 'schedule_id', nullable: true })
  scheduleId: string | null;

  @Column({ type: 'date', name: 'occurrence_date', nullable: true })
  occurrenceDate: string | null;

  @Column({ type: 'smallint', name: 'schedule_slot_order', nullable: true })
  scheduleSlotOrder: number | null;

  @Column({
    type: 'timestamp',
    name: 'handoff_acknowledged_at',
    nullable: true,
  })
  handoffAcknowledgedAt: Date | null;
  @Column({
    type: 'varchar',
    name: 'ai_validation_status',
    length: 20,
    nullable: true,
  })
  aiValidationStatus: AiValidationStatus | null;

  @Column({
    type: 'jsonb',
    name: 'ai_missing_care_plans',
    nullable: true,
  })
  aiMissingCarePlans: string[] | null;

  @Column({
    type: 'boolean',
    name: 'ai_force_submitted',
    default: false,
  })
  aiForceSubmitted: boolean;

  @Column({ type: 'text', name: 'ai_summary', nullable: true })
  aiSummary: string | null;

  @Column({ type: 'timestamp', name: 'ai_validated_at', nullable: true })
  aiValidatedAt: Date | null;

  @Column({ type: 'text', name: 'ai_validation_error', nullable: true })
  aiValidationError: string | null;

  @Column({ type: 'boolean', name: 'ai_incident_detected', default: false })
  aiIncidentDetected: boolean;

  @Column({ type: 'jsonb', name: 'ai_incident_payload', nullable: true })
  aiIncidentPayload: Record<string, unknown> | null;

  @Column({ type: 'timestamp', name: 'ai_review_escalated_at', nullable: true })
  aiReviewEscalatedAt: Date | null;

  @Column({
    type: 'decimal',
    name: 'mileage_amount',
    precision: 8,
    scale: 2,
    nullable: true,
  })
  mileageAmount: number | null;

  @Column({ type: 'text', name: 'mileage_destinations', nullable: true })
  mileageDestinations: string | null;

  @Column({ type: 'text', name: 'mileage_supported_need', nullable: true })
  mileageSupportedNeed: string | null;

  @Column({
    type: 'varchar',
    name: 'mileage_review_status',
    length: 20,
    nullable: true,
  })
  mileageReviewStatus: MileageReviewStatus | null;

  @Column({ type: 'uuid', name: 'mileage_reviewed_by', nullable: true })
  mileageReviewedBy: string | null;

  @Column({ type: 'timestamptz', name: 'mileage_reviewed_at', nullable: true })
  mileageReviewedAt: Date | null;

  @Column({ type: 'text', name: 'mileage_rejection_reason', nullable: true })
  mileageRejectionReason: string | null;

  @Column({
    type: 'varchar',
    name: 'eXPRES_service_classification',
    length: 2,
    nullable: true,
  })
  eXPRESServiceClassification: eXPRESServiceClassification | null;

  @Column({
    type: 'varchar',
    name: 'eXPRES_mileage_classification',
    length: 2,
    nullable: true,
  })
  eXPRESMileageClassification: eXPRESMileageClassification | null;

  // ------------------------------
  // AUDIT COLUMNS
  // ------------------------------
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date;

  // ---------- Audit Tracking ----------
  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @Column({ type: 'uuid', name: 'deleted_by', nullable: true })
  deletedBy: string | null;

  // Not persisted
  tempId?: number;
}
