import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Workflow } from './workflow.entity';
import { WorkflowStep } from './workflow-step.entity';
import { WorkflowLog } from './workflow-log.entity';
import { WorkflowScheduledJobStatus, WorkflowScheduleTiming } from '../types';

@Entity({ name: 'workflow_scheduled_jobs' })
export class WorkflowScheduledJob {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'workflow_id', type: 'uuid' })
  workflowId: string;

  @ManyToOne(() => Workflow, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workflow_id' })
  workflow: Workflow;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @Column({ name: 'schedule_step_id', type: 'uuid' })
  scheduleStepId: string;

  @ManyToOne(() => WorkflowStep, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'schedule_step_id' })
  scheduleStep: WorkflowStep;

  @Column({ name: 'source_log_id', type: 'uuid', nullable: true })
  sourceLogId: string | null;

  @ManyToOne(() => WorkflowLog, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'source_log_id' })
  sourceLog: WorkflowLog | null;

  @Column({ name: 'resume_log_id', type: 'uuid', nullable: true })
  resumeLogId: string | null;

  @ManyToOne(() => WorkflowLog, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'resume_log_id' })
  resumeLog: WorkflowLog | null;

  @Column({ name: 'schedule_timing', type: 'varchar', length: 30 })
  scheduleTiming: WorkflowScheduleTiming;

  @Column({ name: 'run_at', type: 'timestamp' })
  runAt: Date;

  @Column({
    type: 'varchar',
    length: 20,
    default: WorkflowScheduledJobStatus.PENDING,
  })
  status: WorkflowScheduledJobStatus;

  @Column({ name: 'trigger_context', type: 'jsonb', nullable: true })
  triggerContext: Record<string, unknown> | null;

  @Column({ name: 'repeat_until_resolved', type: 'boolean', default: false })
  repeatUntilResolved: boolean;

  @Column({ name: 'repeat_interval_minutes', type: 'int', nullable: true })
  repeatIntervalMinutes: number | null;

  @Column({ name: 'max_attempts', type: 'int', nullable: true })
  maxAttempts: number | null;

  @Column({
    name: 'quiet_hours_start',
    type: 'varchar',
    length: 5,
    nullable: true,
  })
  quietHoursStart: string | null;

  @Column({
    name: 'quiet_hours_end',
    type: 'varchar',
    length: 5,
    nullable: true,
  })
  quietHoursEnd: string | null;

  @Column({ name: 'repeat_key', type: 'varchar', length: 200, nullable: true })
  repeatKey: string | null;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ name: 'locked_at', type: 'timestamp', nullable: true })
  lockedAt: Date | null;

  @Column({ name: 'completed_at', type: 'timestamp', nullable: true })
  completedAt: Date | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
