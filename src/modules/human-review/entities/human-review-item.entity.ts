import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';

/** What kind of content a person has to look at. */
export enum HumanReviewItemType {
  DOCUMENTATION = 'DOCUMENTATION',
  AI_SUGGESTION = 'AI_SUGGESTION',
  VALIDATION_RESULT = 'VALIDATION_RESULT',
  FORM_SUBMISSION = 'FORM_SUBMISSION',
  OTHER = 'OTHER',
}

export enum HumanReviewStatus {
  PENDING = 'PENDING',
  IN_REVIEW = 'IN_REVIEW',
  ESCALATED = 'ESCALATED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum HumanReviewPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  URGENT = 'URGENT',
}

export enum HumanReviewAction {
  CREATED = 'CREATED',
  ASSIGNED = 'ASSIGNED',
  STARTED = 'STARTED',
  ESCALATED = 'ESCALATED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

/** One entry of the audit trail kept on the review item. */
export interface HumanReviewHistoryEntry {
  action: HumanReviewAction;
  fromStatus: HumanReviewStatus | null;
  toStatus: HumanReviewStatus;
  actorId: string | null;
  assigneeId?: string | null;
  note?: string | null;
  at: string;
}

@Entity({ name: 'human_review_items' })
@Index('IDX_human_review_items_org_status', ['orgId', 'status'])
@Index('IDX_human_review_items_org_assignee', ['orgId', 'assignedToId'])
@Index('IDX_human_review_items_org_source', [
  'orgId',
  'sourceType',
  'sourceId',
])
export class HumanReviewItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ name: 'item_type', type: 'varchar', length: 30 })
  itemType: HumanReviewItemType;

  /** Producer of the item, e.g. `visit`, `form-submission`, `ai-suggestion`. */
  @Column({ name: 'source_type', type: 'varchar', length: 60 })
  sourceType: string;

  /** Id of the source record, when there is one. */
  @Column({ name: 'source_id', type: 'uuid', nullable: true })
  sourceId: string | null;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', nullable: true })
  summary: string | null;

  /** Snapshot of the content under review (AI text, validation findings…). */
  @Column({ type: 'jsonb', nullable: true })
  payload: Record<string, unknown> | null;

  @Column({
    type: 'varchar',
    length: 20,
    default: HumanReviewPriority.MEDIUM,
  })
  priority: HumanReviewPriority;

  @Column({ type: 'varchar', length: 20, default: HumanReviewStatus.PENDING })
  status: HumanReviewStatus;

  @Column({ name: 'submitted_by_id', type: 'uuid', nullable: true })
  submittedById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'submitted_by_id' })
  submittedBy: User | null;

  @Column({ name: 'assigned_to_id', type: 'uuid', nullable: true })
  assignedToId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'assigned_to_id' })
  assignedTo: User | null;

  @Column({ name: 'assigned_by_id', type: 'uuid', nullable: true })
  assignedById: string | null;

  @Column({ name: 'assigned_at', type: 'timestamp', nullable: true })
  assignedAt: Date | null;

  @Column({ name: 'decided_by_id', type: 'uuid', nullable: true })
  decidedById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'decided_by_id' })
  decidedBy: User | null;

  @Column({ name: 'decided_at', type: 'timestamp', nullable: true })
  decidedAt: Date | null;

  @Column({ name: 'decision_note', type: 'text', nullable: true })
  decisionNote: string | null;

  @Column({ name: 'due_at', type: 'timestamp', nullable: true })
  dueAt: Date | null;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  history: HumanReviewHistoryEntry[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
