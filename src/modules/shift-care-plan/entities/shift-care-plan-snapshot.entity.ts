import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
} from 'typeorm';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ShiftCarePlanItem } from './shift-care-plan-item.entity';

@Entity({ name: 'shift_care_plan_snapshots' })
export class ShiftCarePlanSnapshot {
  @PrimaryColumn('uuid')
  id: string;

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

  @Column({ type: 'varchar', length: 64, name: 'source_care_plan_labels_hash' })
  sourceCarePlanLabelsHash: string;

  @Column({
    type: 'varchar',
    length: 32,
    name: 'source_care_plan_version',
    nullable: true,
  })
  sourceCarePlanVersion: string | null;

  /**
   * Category keys that had "One Summary for Entire Section" enabled when this
   * snapshot was created. Items in these categories are checkbox-only and the
   * DSP writes one section summary instead of per-item notes.
   */
  @Column({ type: 'jsonb', name: 'one_summary_categories', nullable: true })
  oneSummaryCategories: string[] | null;

  /**
   * Section-level summaries keyed by category key (e.g. { CHECKLIST: '...' })
   * for categories in oneSummaryCategories.
   */
  @Column({ type: 'jsonb', name: 'section_summaries', nullable: true })
  sectionSummaries: Record<string, string> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Column('uuid', { name: 'created_by_user_id' })
  createdByUserId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser: User;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;

  @OneToMany(() => ShiftCarePlanItem, (item) => item.snapshot)
  items: ShiftCarePlanItem[];
}
