import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Group } from '@modules/group/entities/group.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Workflow } from '@modules/workflow/entities/workflow.entity';

export enum ActionItemType {
  ALERT = 'ALERT',
  TASK = 'TASK',
}

export enum DSPTaskType {
  SHIFT = 'SHIFT',
  DOCUMENTATION = 'DOCUMENTATION',
  CARE_PLAN = 'CARE_PLAN',
  FORM = 'FORM',
  FOLLOW_UP = 'FOLLOW_UP',
}

export enum AlertType {
  MISSING_CLOCK_OUT = 'MISSING_CLOCK_OUT',
  GEO_FENCE_VIOLATION = 'GEO_FENCE_VIOLATION',
  GEOFENCE_SUGGESTION = 'GEOFENCE_SUGGESTION',
  START_TIME_DEVIATION = 'START_TIME_DEVIATION',
  END_TIME_DEVIATION = 'END_TIME_DEVIATION',
  CARE_PLAN_VERSION_UPDATED = 'CARE_PLAN_VERSION_UPDATED',
  CARE_PLAN_RENEWAL_DUE = 'CARE_PLAN_RENEWAL_DUE',
  SHIFT_DOCUMENTATION_INCOMPLETE = 'SHIFT_DOCUMENTATION_INCOMPLETE',
  SHIFT_TIME_OVERLAP = 'SHIFT_TIME_OVERLAP',
  WORKFLOW_GENERATED = 'WORKFLOW_GENERATED',
  AI_INCIDENT_DETECTED = 'AI_INCIDENT_DETECTED',
  MANUAL_INCIDENT_REPORTED = 'MANUAL_INCIDENT_REPORTED',
  INCIDENT_KEYWORD_DETECTED = 'INCIDENT_KEYWORD_DETECTED',
  LONG_SHIFT_CLOCK_OUT = 'LONG_SHIFT_CLOCK_OUT',
  CLOCK_OUT_REMINDER = 'CLOCK_OUT_REMINDER',
  BLACKOUT_EXCEPTION_REQUEST = 'BLACKOUT_EXCEPTION_REQUEST',
  MILEAGE_CLAIM_SUBMITTED = 'MILEAGE_CLAIM_SUBMITTED',
  CLOCKOUT_TIME_CHANGE_REQUEST = 'CLOCKOUT_TIME_CHANGE_REQUEST',
  TWO_TO_ONE_DISCREPANCY = 'TWO_TO_ONE_DISCREPANCY',
  NEW_BEHAVIOR_PRESENTED = 'NEW_BEHAVIOR_PRESENTED',
  SHIFT_FORM_SUBMISSION = 'SHIFT_FORM_SUBMISSION',
  EMERGENCY_BUTTON_ACTIVATED = 'EMERGENCY_BUTTON_ACTIVATED',
}

export enum TaskSource {
  AI_ASSIST = 'AI_ASSIST',
  WORKFLOW = 'WORKFLOW',
  SYSTEM = 'SYSTEM',
}

export enum ActionItemPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
}

export enum ActionItemStatus {
  PENDING = 'PENDING',
  ACKNOWLEDGED = 'ACKNOWLEDGED',
  COMPLETED = 'COMPLETED',
  OPEN = 'OPEN',
  IN_PROGRESS = 'IN_PROGRESS',
  DSP_COMPLETED = 'DSP_COMPLETED',
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  REOPENED = 'REOPENED',
}

@Entity('action_items')
export class ActionItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ name: 'type', type: 'varchar', default: ActionItemType.ALERT })
  type: ActionItemType;

  @Column({ name: 'alert_type', type: 'varchar', nullable: true })
  alertType: AlertType | null;

  @Column({ name: 'title' })
  title: string;

  @Column({ name: 'details', type: 'text', nullable: true })
  details: string | null;

  @Column({ name: 'visit_id', nullable: true })
  visitId: string | null;

  @ManyToOne(() => Visit, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit | null;

  @Column({ name: 'dsp_id', nullable: true })
  dspId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'dsp_id' })
  dsp: User | null;

  @Column({ name: 'client_id', nullable: true })
  clientId: string | null;

  @ManyToOne(() => Patient, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'client_id' })
  client: Patient | null;

  @Column({ name: 'assigned_to_id', nullable: true })
  assignedToId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'assigned_to_id' })
  assignedTo: User | null;

  @Column({ name: 'assigned_group_id', nullable: true })
  assignedGroupId: string | null;

  @ManyToOne(() => Group, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'assigned_group_id' })
  assignedGroup: Group | null;

  @Column({
    name: 'priority',
    type: 'varchar',
    default: ActionItemPriority.MEDIUM,
  })
  priority: ActionItemPriority;

  @Column({
    name: 'status',
    type: 'varchar',
    default: ActionItemStatus.PENDING,
  })
  status: ActionItemStatus;

  @Column({ name: 'send_auto_notifications', type: 'boolean', default: true })
  sendAutoNotifications: boolean;

  @Column({ name: 'acknowledged_by', type: 'uuid', nullable: true })
  acknowledgedBy: string | null;

  @Column({ name: 'acknowledged_at', type: 'timestamp', nullable: true })
  acknowledgedAt: Date | null;

  @Column({ name: 'context', type: 'jsonb', nullable: true })
  context: Record<string, unknown> | null;

  // ── Task Identity Fields ────────────────────────────────────────
  // Alerts are deduped by (org_id, visit_id, alert_type) via partial index.
  // Tasks are deduped by (org_id, task_key) via partial index.
  // task_key is a stable identifier for the unit of work, e.g.
  // "AI_SUGGESTION_REVIEW:<uuid>" or "WORKFLOW:<dedupKey>".

  @Column({ name: 'task_key', type: 'varchar', nullable: true })
  taskKey: string | null;

  @Column({ name: 'task_source', type: 'varchar', length: 30, nullable: true })
  taskSource: TaskSource | null;

  // ── DSP Task Lifecycle Fields ─────────────────────────────────────

  @Column({ name: 'task_type', type: 'varchar', length: 30, nullable: true })
  taskType: DSPTaskType | null;

  @Column({ name: 'requires_verification', type: 'boolean', default: false })
  requiresVerification: boolean;

  @Column({ name: 'verifier_id', type: 'uuid', nullable: true })
  verifierId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'verifier_id' })
  verifier: User | null;

  @Column({ name: 'completed_by', type: 'uuid', nullable: true })
  completedBy: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'completed_by' })
  completedByUser: User | null;

  @Column({ name: 'completed_at', type: 'timestamp', nullable: true })
  completedAt: Date | null;

  @Column({ name: 'verified_by', type: 'uuid', nullable: true })
  verifiedBy: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'verified_by' })
  verifiedByUser: User | null;

  @Column({ name: 'verified_at', type: 'timestamp', nullable: true })
  verifiedAt: Date | null;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason: string | null;

  @Column({ name: 'workflow_id', type: 'uuid', nullable: true })
  workflowId: string | null;

  @ManyToOne(() => Workflow, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'workflow_id' })
  workflow: Workflow | null;

  @Column({ name: 'shift_id', type: 'uuid', nullable: true })
  shiftId: string | null;

  @ManyToOne(() => Visit, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'shift_id' })
  shift: Visit | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
