import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';

export enum FamilyShiftFreeformNoteScope {
  SHIFT = 'SHIFT',
  CHECKLIST = 'CHECKLIST',
  ITEM = 'ITEM',
}

@Entity({ name: 'family_shift_freeform_notes' })
export class FamilyShiftFreeformNote {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column('uuid', { name: 'shift_care_plan_item_id', nullable: true })
  shiftCarePlanItemId: string | null;

  @ManyToOne(() => ShiftCarePlanItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'shift_care_plan_item_id' })
  shiftCarePlanItem: ShiftCarePlanItem | null;

  @Column('uuid', { name: 'author_user_id' })
  authorUserId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author_user_id' })
  authorUser: User;

  @Column({ type: 'varchar', length: 16, name: 'note_scope', default: 'SHIFT' })
  noteScope: FamilyShiftFreeformNoteScope;

  @Column({ type: 'text' })
  content: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
