import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum WorkflowNotificationDeliveryStatus {
  SENT = 'SENT',
  PENDING = 'PENDING',
  FAILED = 'FAILED',
  /** Channel provider (e.g. Twilio) is not configured for this environment. */
  SKIPPED_NOT_CONFIGURED = 'SKIPPED_NOT_CONFIGURED',
}

@Entity({ name: 'workflow_notification_delivery_logs' })
export class WorkflowNotificationDeliveryLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'workflow_id', type: 'uuid', nullable: true })
  workflowId: string | null;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @Column({ name: 'template_id', type: 'uuid', nullable: true })
  templateId: string | null;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ type: 'varchar', length: 30 })
  channel: string;

  @Column({ type: 'varchar', length: 30 })
  status: WorkflowNotificationDeliveryStatus;

  @Column({ name: 'recipient', type: 'varchar', length: 200, nullable: true })
  recipient: string | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
