import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export enum OfflineSyncEventType {
  QUEUED = 'QUEUED',
  SYNCED = 'SYNCED',
  FAILED = 'FAILED',
  CONFLICTED = 'CONFLICTED',
  RETRIED = 'RETRIED',
  DUPLICATE = 'DUPLICATE',
  DUPLICATE_REJECTED = 'DUPLICATE_REJECTED',
  RESOLVED = 'RESOLVED',
  COMPLIANCE_CONFIRMED = 'COMPLIANCE_CONFIRMED',
  COMPLIANCE_REJECTED = 'COMPLIANCE_REJECTED',
}

/** Append-only audit trail of an offline sync action. No payload / PHI text. */
@Entity({ name: 'offline_sync_action_events' })
@Index('IDX_offline_sync_action_events_action', ['syncActionId', 'createdAt'])
export class OfflineSyncActionEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'sync_action_id' })
  syncActionId: string;

  @Column('uuid', { name: 'action_id' })
  actionId: string;

  @Column({ type: 'varchar', length: 40, name: 'event' })
  event: OfflineSyncEventType;

  @Column({ type: 'varchar', length: 20, name: 'status_after', nullable: true })
  statusAfter: string | null;

  @Column('uuid', { name: 'actor_user_id', nullable: true })
  actorUserId: string | null;

  @Column({ type: 'varchar', length: 64, name: 'payload_hash', nullable: true })
  payloadHash: string | null;

  @Column({ type: 'text', name: 'detail', nullable: true })
  detail: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
