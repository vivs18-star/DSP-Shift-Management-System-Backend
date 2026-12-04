import { Organization } from '@modules/organization/entities/organization.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  OneToMany,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
} from 'typeorm';
import { WorkflowStep } from './workflow-step.entity';
import { WorkflowConnection } from './workflow-connection.entity';
import { TargetObject, TriggerType } from '../types';

@Entity({ name: 'workflows' })
export class Workflow {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'target_object', type: 'varchar', length: 30 })
  targetObject: TargetObject;

  @Column({ name: 'trigger_type', type: 'varchar', length: 30 })
  triggerType: TriggerType;

  @Column({ type: 'varchar', length: 20, default: 'DRAFT' })
  status: string;

  @Column({
    name: 'cron_expression',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  cronExpression: string | null;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;

  @Column({ name: 'deleted_by', type: 'uuid', nullable: true })
  deletedBy: string | null;

  @Column({ name: 'information_leaving_org', type: 'boolean', default: false })
  informationLeavingOrg: boolean;

  @OneToMany(() => WorkflowStep, (s) => s.workflow, { cascade: true })
  steps: WorkflowStep[];

  @OneToMany(() => WorkflowConnection, (c) => c.workflow, { cascade: true })
  connections: WorkflowConnection[];
}
