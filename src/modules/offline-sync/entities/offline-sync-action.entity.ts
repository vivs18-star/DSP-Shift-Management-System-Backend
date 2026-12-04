import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum OfflineSyncActionType {
  CLOCK_IN = 'CLOCK_IN',
  CLOCK_OUT = 'CLOCK_OUT',
  BREAK = 'BREAK',
  INCIDENT = 'INCIDENT',
}

/**
 * - PENDING: stored, not applied yet (or being applied).
 * - SYNCED: applied (or matched an identical server record).
 * - FAILED: could not be applied; stays visible until retried or resolved.
 * - CONFLICT: server state differs; never overwritten without a resolution.
 * - DISCARDED: a reviewer resolved it by keeping the server state.
 */
export enum OfflineSyncStatus {
  PENDING = 'PENDING',
  SYNCED = 'SYNCED',
  FAILED = 'FAILED',
  CONFLICT = 'CONFLICT',
  DISCARDED = 'DISCARDED',
}

/** EVV / payer compliance gate for offline time records. */
export enum OfflineSyncComplianceStatus {
  NOT_REQUIRED = 'NOT_REQUIRED',
  PENDING_REVIEW = 'PENDING_REVIEW',
  CONFIRMED = 'CONFIRMED',
  REJECTED = 'REJECTED',
}

export enum OfflineSyncResolution {
  KEEP_SERVER = 'KEEP_SERVER',
  KEEP_CLIENT = 'KEEP_CLIENT',
}

/** Time records that stay unofficial until EVV / payer compliance is confirmed. */
export const TIME_TRACKING_ACTION_TYPES: readonly OfflineSyncActionType[] = [
  OfflineSyncActionType.CLOCK_IN,
  OfflineSyncActionType.CLOCK_OUT,
  OfflineSyncActionType.BREAK,
];

export const OFFLINE_SYNC_ACTION_UNIQUE_INDEX =
  'UQ_offline_sync_actions_org_action_id';

/**
 * One field action (clock, break, incident) queued on a device while offline.
 * The payload is stored AES-256-GCM encrypted; only non-PHI metadata is plain.
 */
@Entity({ name: 'offline_sync_actions' })
@Index(OFFLINE_SYNC_ACTION_UNIQUE_INDEX, ['orgId', 'actionId'], {
  unique: true,
})
export class OfflineSyncAction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'user_id' })
  userId: string;

  @Column({ type: 'varchar', length: 40, name: 'user_role', nullable: true })
  userRole: string | null;

  /** Device-generated unique id of the action. */
  @Column('uuid', { name: 'action_id' })
  actionId: string;

  @Column({ type: 'varchar', length: 20, name: 'action_type' })
  actionType: OfflineSyncActionType;

  /** Server visit the action applies to (known, or resolved after sync). */
  @Column('uuid', { name: 'visit_id', nullable: true })
  visitId: string | null;

  /** actionId of the offline CLOCK_IN this action belongs to, when the visit was created offline. */
  @Column('uuid', { name: 'visit_action_id', nullable: true })
  visitActionId: string | null;

  @Column({ type: 'varchar', length: 20, name: 'status' })
  status: OfflineSyncStatus;

  @Column({ type: 'varchar', length: 10, name: 'key_version' })
  keyVersion: string;

  @Column({ type: 'text', name: 'payload_iv' })
  payloadIv: string;

  @Column({ type: 'text', name: 'payload_tag' })
  payloadTag: string;

  @Column({ type: 'text', name: 'payload_ciphertext' })
  payloadCiphertext: string;

  @Column({ type: 'varchar', length: 64, name: 'payload_hash' })
  payloadHash: string;

  @Column({ type: 'timestamptz', name: 'client_recorded_at' })
  clientRecordedAt: Date;

  @Column({ type: 'timestamptz', name: 'server_received_at' })
  serverReceivedAt: Date;

  @Column({ type: 'timestamptz', name: 'synced_at', nullable: true })
  syncedAt: Date | null;

  @Column({ type: 'int', name: 'retry_count', default: 0 })
  retryCount: number;

  @Column({ type: 'text', name: 'last_error', nullable: true })
  lastError: string | null;

  /** Set while a FAILED action is retryable; null means it needs a person. */
  @Column({ type: 'timestamptz', name: 'next_retry_at', nullable: true })
  nextRetryAt: Date | null;

  @Column({ type: 'text', name: 'conflict_reason', nullable: true })
  conflictReason: string | null;

  @Column({ type: 'jsonb', name: 'conflict_details', nullable: true })
  conflictDetails: Record<string, unknown> | null;

  @Column('uuid', { name: 'result_entity_id', nullable: true })
  resultEntityId: string | null;

  @Column({ type: 'varchar', length: 20, name: 'source', default: 'OFFLINE' })
  source: string;

  /** False until EVV / payer compliance is confirmed for time records. */
  @Column({ type: 'boolean', name: 'official', default: false })
  official: boolean;

  @Column({ type: 'varchar', length: 20, name: 'compliance_status' })
  complianceStatus: OfflineSyncComplianceStatus;

  @Column('uuid', { name: 'compliance_reviewed_by', nullable: true })
  complianceReviewedBy: string | null;

  @Column({
    type: 'timestamptz',
    name: 'compliance_reviewed_at',
    nullable: true,
  })
  complianceReviewedAt: Date | null;

  @Column({ type: 'text', name: 'compliance_note', nullable: true })
  complianceNote: string | null;

  @Column({ type: 'varchar', length: 20, name: 'resolution', nullable: true })
  resolution: OfflineSyncResolution | null;

  @Column('uuid', { name: 'resolved_by', nullable: true })
  resolvedBy: string | null;

  @Column({ type: 'timestamptz', name: 'resolved_at', nullable: true })
  resolvedAt: Date | null;

  @Column({ type: 'text', name: 'resolution_note', nullable: true })
  resolutionNote: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
