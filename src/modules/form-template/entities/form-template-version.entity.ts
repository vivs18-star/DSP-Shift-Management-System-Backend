import { User } from '@modules/user/entities/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { FormTemplate } from './form-template.entity';
import type { FormTemplateTargetAudience } from './form-template.entity';
import type { FormTemplateSchema } from '../form-template.types';

export enum FormTemplateVersionStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  RETIRED = 'RETIRED',
}

@Entity({ name: 'form_template_versions' })
export class FormTemplateVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'template_id' })
  templateId: string;

  @ManyToOne(() => FormTemplate, (t) => t.versions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'template_id' })
  template: FormTemplate;

  @Column({ type: 'int' })
  version: number;

  @Column({ type: 'jsonb' })
  schema: FormTemplateSchema;

  @Column({
    type: 'varchar',
    length: 40,
    name: 'target_audience',
    default: 'USER_ROLES',
  })
  targetAudience: FormTemplateTargetAudience;

  @Column({ type: 'boolean', name: 'target_all_entities', default: true })
  targetAllEntities: boolean;

  @Column('uuid', {
    array: true,
    name: 'target_entity_ids',
    default: () => "'{}'",
  })
  targetEntityIds: string[];

  @Column('uuid', {
    array: true,
    name: 'user_roles',
    default: () => "'{}'",
  })
  userRoles: string[];

  @Column({
    type: 'varchar',
    length: 20,
    default: FormTemplateVersionStatus.PUBLISHED,
  })
  status: FormTemplateVersionStatus;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by' })
  createdBy: User | null;

  @Column('uuid', { name: 'published_by', nullable: true })
  publishedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'published_by' })
  publishedBy: User | null;

  @Column({ name: 'published_at', type: 'timestamp', nullable: true })
  publishedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
