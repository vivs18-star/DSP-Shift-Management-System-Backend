import { User } from '@modules/user/entities/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
} from 'typeorm';
import { FormTemplateVersion } from './form-template-version.entity';
import type { FormTemplateSchema } from '../form-template.types';

export enum FormEntityScope {
  CLIENT = 'CLIENT',
  DSP = 'DSP',
  CARE_COORDINATOR = 'CARE_COORDINATOR',
}

export enum FormTemplateStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  RETIRED = 'RETIRED',
}

export enum FormTemplateTargetAudience {
  USER_ROLES = 'USER_ROLES',
  INDIVIDUAL_USER = 'INDIVIDUAL_USER',
}

export enum FormTemplateType {
  GENERIC_FORM = 'GENERIC_FORM',
  CARE_PLAN = 'CARE_PLAN',
  EMERGENCY_PLAN = 'EMERGENCY_PLAN',
}

/** Template types that target clients instead of user roles. */
export function isClientAudienceTemplateType(
  templateType: FormTemplateType | string | null | undefined,
): boolean {
  return (
    templateType === FormTemplateType.CARE_PLAN ||
    templateType === FormTemplateType.EMERGENCY_PLAN
  );
}

export function isEmergencyPlanTemplateType(
  templateType: FormTemplateType | string | null | undefined,
): boolean {
  return templateType === FormTemplateType.EMERGENCY_PLAN;
}

/**
 * Care Supports may choose All/Specific Clients.
 * Emergency Plan templates are always org-wide; client assignment is on the plan.
 */
export function supportsSelectableClientAudience(
  templateType: FormTemplateType | string | null | undefined,
): boolean {
  return templateType === FormTemplateType.CARE_PLAN;
}

@Entity({ name: 'form_templates' })
export class FormTemplate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column('uuid', { name: 'folder_id' })
  folderId: string;

  @Column({ type: 'varchar', length: 40, name: 'entity_scope', nullable: true })
  entityScope: FormEntityScope | null;

  @Column({
    type: 'varchar',
    length: 40,
    name: 'template_type',
    default: FormTemplateType.GENERIC_FORM,
  })
  templateType: FormTemplateType;

  @Column({ type: 'boolean', name: 'target_all_entities', default: true })
  targetAllEntities: boolean;

  @Column({
    type: 'varchar',
    length: 40,
    name: 'target_audience',
    default: FormTemplateTargetAudience.USER_ROLES,
  })
  targetAudience: FormTemplateTargetAudience;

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

  @Column({ type: 'varchar', length: 20 })
  status: FormTemplateStatus;

  @Column({ type: 'int', name: 'current_version', default: 0 })
  currentVersion: number;

  @Column({ type: 'jsonb', name: 'draft_schema', nullable: true })
  draftSchema: FormTemplateSchema | null;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by' })
  createdBy: User | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;

  @OneToMany(() => FormTemplateVersion, (v) => v.template)
  versions: FormTemplateVersion[];
}
