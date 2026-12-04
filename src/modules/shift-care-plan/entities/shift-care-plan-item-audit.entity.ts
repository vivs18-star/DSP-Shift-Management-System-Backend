import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ShiftCarePlanItem } from './shift-care-plan-item.entity';

export enum ShiftCarePlanItemAuditAction {
  SUGGESTION_GENERATED = 'SUGGESTION_GENERATED',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  EDITED = 'EDITED',
  UNRESOLVED = 'UNRESOLVED',
  COMMENT_SAVED = 'COMMENT_SAVED',
}

@Entity({ name: 'shift_care_plan_item_audit' })
export class ShiftCarePlanItemAudit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'item_id' })
  itemId: string;

  @ManyToOne(() => ShiftCarePlanItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'item_id' })
  item: ShiftCarePlanItem;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ type: 'text', name: 'item_label' })
  itemLabel: string;

  @Column({ type: 'text', name: 'ai_suggested_text', nullable: true })
  aiSuggestedText: string | null;

  @Column({ type: 'text', name: 'final_saved_text', nullable: true })
  finalSavedText: string | null;

  @Column({ type: 'varchar', length: 32, name: 'action_status' })
  actionStatus: ShiftCarePlanItemAuditAction;

  @Column('uuid', { name: 'actor_user_id', nullable: true })
  actorUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'actor_user_id' })
  actorUser: User | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
