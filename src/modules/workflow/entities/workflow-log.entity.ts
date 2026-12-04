import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
} from 'typeorm';
import { Workflow } from './workflow.entity';

@Entity({ name: 'workflow_logs' })
export class WorkflowLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'workflow_id', type: 'uuid' })
  workflowId: string;

  @Column({ name: 'execution_id', type: 'uuid', nullable: true })
  executionId: string | null;

  @Column({ name: 'parent_log_id', type: 'uuid', nullable: true })
  parentLogId: string | null;

  @Column({ name: 'root_log_id', type: 'uuid', nullable: true })
  rootLogId: string | null;

  @ManyToOne(() => Workflow, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workflow_id' })
  workflow: Workflow;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @Column({
    name: 'triggered_at',
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP',
  })
  triggeredAt: Date;

  @Column({ type: 'varchar', length: 20 })
  status: string;

  @Column({ name: 'trigger_context', type: 'jsonb', nullable: true })
  triggerContext: Record<string, unknown> | null;

  @Column({ name: 'step_results', type: 'jsonb', nullable: true })
  stepResults: unknown[] | null;

  @Column({ name: 'completed_at', type: 'timestamp', nullable: true })
  completedAt: Date | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
