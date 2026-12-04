import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { ClientChecklistResult } from '../client-checklist.service';

export enum ClientChecklistJobStatus {
  QUEUED = 'queued',
  EXTRACTING = 'extracting',
  GENERATING = 'generating',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export const ACTIVE_CLIENT_CHECKLIST_JOB_STATUSES = [
  ClientChecklistJobStatus.QUEUED,
  ClientChecklistJobStatus.EXTRACTING,
  ClientChecklistJobStatus.GENERATING,
];

@Entity({ name: 'client_checklist_jobs' })
export class ClientChecklistJob {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'client_id' })
  clientId: string;

  @Column('uuid', { name: 'file_id' })
  fileId: string;

  @Column({ type: 'varchar', length: 255 })
  filename: string;

  @Column('uuid', { name: 'requested_by' })
  requestedBy: string;

  @Column('uuid', { name: 'notify_user_ids', array: true, default: '{}' })
  notifyUserIds: string[];

  @Column({
    type: 'varchar',
    length: 16,
    default: ClientChecklistJobStatus.QUEUED,
  })
  status: ClientChecklistJobStatus;

  /** Set once the requester stopped waiting; completion then notifies. */
  @Column({ name: 'deliver_in_background', type: 'boolean', default: false })
  deliverInBackground: boolean;

  @Column({ name: 'processed_pages', type: 'int', default: 0 })
  processedPages: number;

  @Column({ name: 'total_pages', type: 'int', default: 0 })
  totalPages: number;

  @Column({ type: 'jsonb', nullable: true })
  result: ClientChecklistResult | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ name: 'heartbeat_at', type: 'timestamp', nullable: true })
  heartbeatAt: Date | null;

  @Column({ name: 'started_at', type: 'timestamp', nullable: true })
  startedAt: Date | null;

  @Column({ name: 'completed_at', type: 'timestamp', nullable: true })
  completedAt: Date | null;

  @Column({ name: 'reviewed_at', type: 'timestamp', nullable: true })
  reviewedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
