import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import {
  DocumentValidationRunKind,
  DocumentValidationRunStatus,
} from '../document-validation.types';

/** One pass of the weekly bot or the monthly AI audit, for one organization. */
@Entity({ name: 'document_validation_runs' })
@Index('IDX_document_validation_runs_org_created', ['orgId', 'createdAt'])
export class DocumentValidationRun {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({ type: 'varchar', length: 16 })
  kind: DocumentValidationRunKind;

  @Column({ type: 'varchar', length: 16 })
  status: DocumentValidationRunStatus;

  /** Null for scheduled runs; the admin who started a manual run otherwise. */
  @Column('uuid', { name: 'triggered_by', nullable: true })
  triggeredBy: string | null;

  /** Bot: oldest upload date inspected. AI: oldest bot finding sampled. */
  @Column({ type: 'timestamp', name: 'window_start', nullable: true })
  windowStart: Date | null;

  @Column({ type: 'int', name: 'files_checked', default: 0 })
  filesChecked: number;

  /** Findings this run sent to human review. */
  @Column({ type: 'int', name: 'flagged_count', default: 0 })
  flaggedCount: number;

  /** AI audit: findings where the AI reached the same verdict as the bot. */
  @Column({ type: 'int', name: 'agreement_count', default: 0 })
  agreementCount: number;

  @Column({ type: 'int', name: 'error_count', default: 0 })
  errorCount: number;

  @Column({ type: 'text', name: 'error_message', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'timestamp', name: 'started_at' })
  startedAt: Date;

  @Column({ type: 'timestamp', name: 'completed_at', nullable: true })
  completedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
