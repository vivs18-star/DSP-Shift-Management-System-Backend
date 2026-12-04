import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { FormSubmission } from '@modules/form-submission/entities/form-submission.entity';
import { FormTemplate } from '@modules/form-template/entities/form-template.entity';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { User } from '@modules/user/entities/user.entity';

export enum EmergencyPlanScope {
  GLOBAL = 'GLOBAL',
  CLIENTS = 'CLIENTS',
}

export enum EmergencyPlanSourceType {
  FORM = 'FORM',
  DOCUMENT = 'DOCUMENT',
}

/**
 * Lifecycle of an emergency plan.
 * Only APPROVED plans are ever served as the "current" plan (emergency button,
 * offline cache). WITHDRAWN and SUPERSEDED plans stay for audit/history only.
 */
export enum EmergencyPlanStatus {
  APPROVED = 'APPROVED',
  SUPERSEDED = 'SUPERSEDED',
  WITHDRAWN = 'WITHDRAWN',
}

@Entity({ name: 'emergency_plans' })
export class EmergencyPlan {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({
    type: 'varchar',
    length: 20,
    default: EmergencyPlanScope.GLOBAL,
  })
  scope: EmergencyPlanScope;

  @Column('uuid', {
    array: true,
    name: 'client_ids',
    default: () => "'{}'",
  })
  clientIds: string[];

  @Column({
    type: 'varchar',
    length: 20,
    name: 'source_type',
  })
  sourceType: EmergencyPlanSourceType;

  @Column('uuid', { name: 'template_id', nullable: true })
  templateId: string | null;

  @ManyToOne(() => FormTemplate, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'template_id' })
  template: FormTemplate | null;

  @Column('uuid', { name: 'form_submission_id', nullable: true })
  formSubmissionId: string | null;

  @ManyToOne(() => FormSubmission, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'form_submission_id' })
  formSubmission: FormSubmission | null;

  @Column('uuid', { name: 'file_id', nullable: true })
  fileId: string | null;

  @ManyToOne(() => FileRecord, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'file_id' })
  file: FileRecord | null;

  @Column({
    type: 'varchar',
    length: 20,
    default: EmergencyPlanStatus.APPROVED,
  })
  status: EmergencyPlanStatus;

  /** Incremented on every content change so cached copies can detect edits. */
  @Column({ type: 'int', default: 1 })
  version: number;

  @Column({ type: 'timestamptz', name: 'status_changed_at', nullable: true })
  statusChangedAt: Date | null;

  @Column('uuid', { name: 'superseded_by_plan_id', nullable: true })
  supersededByPlanId: string | null;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdBy: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  createdByUser: User | null;

  @Column('uuid', { name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @Column('uuid', { name: 'deleted_by', nullable: true })
  deletedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;
}
