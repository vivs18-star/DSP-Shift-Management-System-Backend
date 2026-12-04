import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CarePlanFrequencyKind } from '@modules/patient/entities/patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ShiftCarePlanSnapshot } from './shift-care-plan-snapshot.entity';

export enum ShiftCarePlanItemStatus {
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
  SKIPPED = 'SKIPPED',
}

@Entity({ name: 'shift_care_plan_items' })
export class ShiftCarePlanItem {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid', { name: 'snapshot_id' })
  snapshotId: string;

  @ManyToOne(() => ShiftCarePlanSnapshot, (s) => s.items, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'snapshot_id' })
  snapshot: ShiftCarePlanSnapshot;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column('uuid', { name: 'client_id' })
  clientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'client_id' })
  client: Patient;

  @Column('uuid', { name: 'source_label_key' })
  sourceLabelKey: string;

  @Column('text')
  label: string;

  @Column({ type: 'varchar', length: 32, name: 'frequency_kind' })
  frequencyKind: CarePlanFrequencyKind;

  @Column({ type: 'int', name: 'interval_hours', nullable: true })
  intervalHours: number | null;

  @Column({ type: 'int', name: 'times_per_day', nullable: true })
  timesPerDay: number | null;

  /** Required when frequencyKind is EVERY_X_DAYS. */
  @Column({ type: 'int', name: 'interval_days', nullable: true })
  intervalDays: number | null;

  /** Optional for WEEKLY: 0 = Sunday … 6 = Saturday. */
  @Column({ type: 'smallint', name: 'day_of_week', nullable: true })
  dayOfWeek: number | null;

  @Column({ type: 'boolean', name: 'comment_required', default: false })
  commentRequired: boolean;

  @Column({ type: 'boolean', name: 'time_required', default: false })
  timeRequired: boolean;

  @Column({ type: 'boolean', name: 'is_required', default: false })
  isRequired: boolean;

  @Column({
    type: 'varchar',
    length: 200,
    name: 'comment_help_text',
    nullable: true,
  })
  commentHelpText: string | null;

  @Column({
    type: 'varchar',
    length: 200,
    name: 'time_help_text',
    nullable: true,
  })
  timeHelpText: string | null;

  @Column({ type: 'varchar', length: 32, default: 'CHECKLIST' })
  category: string;

  @Column({
    type: 'varchar',
    length: 32,
    name: 'category_color',
    nullable: true,
  })
  categoryColor: string | null;

  @Column({
    type: 'varchar',
    length: 16,
    default: ShiftCarePlanItemStatus.PENDING,
  })
  status: string;

  @Column({ type: 'timestamp', name: 'completed_at', nullable: true })
  completedAt: Date | null;

  @Column('uuid', { name: 'completed_by_user_id', nullable: true })
  completedByUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'completed_by_user_id' })
  completedByUser: User | null;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'jsonb', name: 'ai_flags', nullable: true })
  aiFlags: Record<string, unknown> | null;

  @Column({ type: 'timestamp', name: 'client_updated_at' })
  clientUpdatedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;
}
