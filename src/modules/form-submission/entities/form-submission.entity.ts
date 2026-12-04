import {
  FormEntityScope,
  FormTemplate,
} from '@modules/form-template/entities/form-template.entity';
import { FormTemplateVersion } from '@modules/form-template/entities/form-template-version.entity';
import type { FormSubmissionData } from '@modules/form-template/form-template.types';
import { User } from '@modules/user/entities/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
} from 'typeorm';

export enum FormSubmissionStatus {
  SUBMITTED = 'SUBMITTED',
  DRAFT = 'DRAFT',
}

@Entity({ name: 'form_submissions' })
export class FormSubmission {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'template_id' })
  templateId: string;

  @ManyToOne(() => FormTemplate, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'template_id' })
  template: FormTemplate;

  @Column('uuid', { name: 'template_version_id' })
  templateVersionId: string;

  @ManyToOne(() => FormTemplateVersion, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'template_version_id' })
  templateVersion: FormTemplateVersion;

  @Column({ type: 'varchar', length: 40, name: 'entity_type', nullable: true })
  entityType: FormEntityScope | null;

  @Column('uuid', { name: 'entity_id', nullable: true })
  entityId: string | null;

  @Column({ type: 'jsonb' })
  data: FormSubmissionData;

  @Column({
    type: 'varchar',
    length: 30,
    default: FormSubmissionStatus.SUBMITTED,
  })
  status: FormSubmissionStatus;

  @Column('uuid', { name: 'submitted_by', nullable: true })
  submittedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'submitted_by' })
  submittedBy: User | null;

  @Column({ name: 'submitted_at', type: 'timestamp', nullable: true })
  submittedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;
}
