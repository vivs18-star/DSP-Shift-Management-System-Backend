import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

export enum SyncRejectionKind {
  /** Business-rule rejection (4xx); retrying the same payload will not help. */
  REJECTED = 'REJECTED',
  /** Unexpected server error; the device keeps the row and retries. */
  ERROR = 'ERROR',
}

/** One row per offline-sync visit that `bulk-upsert` did not save. No notes or PHI text. */
@Entity({ name: 'sync_rejections' })
export class SyncRejection {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id', nullable: true })
  orgId: string | null;

  @Column('uuid', { name: 'dsp_id', nullable: true })
  dspId: string | null;

  @Column('uuid', { name: 'client_id', nullable: true })
  clientId: string | null;

  @Column('uuid', { name: 'visit_id', nullable: true })
  visitId: string | null;

  @Column('uuid', { name: 'client_visit_id', nullable: true })
  clientVisitId: string | null;

  @Column({ type: 'int', name: 'temp_id', nullable: true })
  tempId: number | null;

  @Column({ type: 'varchar', length: 30, name: 'visit_status', nullable: true })
  visitStatus: string | null;

  @Column({ type: 'timestamp', name: 'started_at', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamp', name: 'ended_at', nullable: true })
  endedAt: Date | null;

  @Column({ type: 'varchar', length: 20, name: 'kind' })
  kind: SyncRejectionKind;

  @Column({ type: 'int', name: 'http_status', nullable: true })
  httpStatus: number | null;

  @Column({ type: 'varchar', length: 50, name: 'error_code', nullable: true })
  errorCode: string | null;

  @Column({ type: 'text', name: 'reason', nullable: true })
  reason: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
