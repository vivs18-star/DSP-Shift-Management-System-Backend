import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';

export enum AiSuggestionStatus {
  AWAITING_REVIEW = 'AWAITING_REVIEW',
  UNRESOLVED = 'UNRESOLVED',
  IN_REVIEW = 'IN_REVIEW',
  REJECTED = 'REJECTED',
  ACCEPTED = 'ACCEPTED',
  EDITED_ACCEPTED = 'EDITED_ACCEPTED',
  REVIEWED = 'REVIEWED',
  DISMISSED = 'DISMISSED',
}

export enum AiSuggestionConfidence {
  HIGH = 'HIGH',
  MEDIUM = 'MEDIUM',
  LOW = 'LOW',
}

export enum AiSuggestionType {
  CARE_PLAN_ALIGN = 'CARE_PLAN_ALIGN',
  SHIFT_SUMMARY = 'SHIFT_SUMMARY',
  INCIDENT_DETECTION = 'INCIDENT_DETECTION',
}

@Entity({ name: 'ai_suggestions' })
export class AiSuggestion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column('uuid', { name: 'shift_care_plan_item_id', nullable: true })
  shiftCarePlanItemId: string | null;

  @ManyToOne(() => ShiftCarePlanItem, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'shift_care_plan_item_id' })
  shiftCarePlanItem: ShiftCarePlanItem | null;

  @Column({ type: 'varchar', length: 32, name: 'suggestion_type' })
  suggestionType: AiSuggestionType;

  @Column({
    type: 'varchar',
    length: 32,
    default: AiSuggestionStatus.AWAITING_REVIEW,
  })
  status: AiSuggestionStatus;

  @Column({ type: 'varchar', length: 16, nullable: true })
  confidence: AiSuggestionConfidence | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'item_type_label',
    nullable: true,
  })
  itemTypeLabel: string | null;

  @Column({ type: 'text', name: 'suggestion_text' })
  suggestionText: string;

  @Column({ type: 'text', name: 'edited_text', nullable: true })
  editedText: string | null;

  @Column({ type: 'jsonb', name: 'fastapi_response', nullable: true })
  fastapiResponse: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  fields: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  usage: Record<string, unknown> | null;

  @Column({ type: 'jsonb', name: 'care_plan_coverage', nullable: true })
  carePlanCoverage: Record<string, boolean> | null;

  @Column('uuid', { name: 'assigned_to_user_id', nullable: true })
  assignedToUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assigned_to_user_id' })
  assignedToUser: User | null;

  @Column('uuid', { name: 'reviewed_by_user_id', nullable: true })
  reviewedByUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'reviewed_by_user_id' })
  reviewedByUser: User | null;

  @Column({ type: 'timestamp', name: 'reviewed_at', nullable: true })
  reviewedAt: Date | null;

  @Column({ type: 'text', name: 'reject_reason', nullable: true })
  rejectReason: string | null;

  @Column({ type: 'timestamp', name: 'escalated_at', nullable: true })
  escalatedAt: Date | null;

  @Column({
    type: 'varchar',
    length: 128,
    name: 'external_request_id',
    nullable: true,
  })
  externalRequestId: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
