import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';

export enum ShiftEvidenceType {
  NOTEPAD = 'NOTEPAD',
  VOICE = 'VOICE',
  IMAGE = 'IMAGE',
  NOTE = 'NOTE',
}

@Entity({ name: 'shift_evidence' })
export class ShiftEvidence {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid', { name: 'shift_id' })
  shiftId: string;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'shift_id' })
  shift: Visit;

  @Column({ type: 'varchar', length: 16 })
  type: ShiftEvidenceType;

  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({ type: 'text', name: 'transcript_text', nullable: true })
  transcriptText: string | null;

  @Column('uuid', { name: 'file_id', nullable: true })
  fileId: string | null;

  @Column('uuid', { name: 'linked_item_id', nullable: true })
  linkedItemId: string | null;

  @ManyToOne(() => ShiftCarePlanItem, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'linked_item_id' })
  linkedItem: ShiftCarePlanItem | null;

  @Column('uuid', { name: 'created_by_user_id' })
  createdByUserId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser: User;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;
}
