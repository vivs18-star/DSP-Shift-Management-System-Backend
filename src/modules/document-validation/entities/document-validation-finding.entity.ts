import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  DocumentValidationFlaggedBy,
  DocumentValidationReviewStatus,
  DocumentValidationVerdict,
} from '../document-validation.types';

/** The bot's verdict on one uploaded file, plus the AI audit and human review of it. */
@Entity({ name: 'document_validation_findings' })
@Index('IDX_document_validation_findings_org_status', [
  'orgId',
  'reviewStatus',
])
@Index('IDX_document_validation_findings_file', ['fileId'])
export class DocumentValidationFinding {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'run_id' })
  runId: string;

  @Column('uuid', { name: 'file_id' })
  fileId: string;

  /** Category the file was uploaded as, when the bot checked it. */
  @Column({ type: 'varchar', length: 120 })
  category: string;

  @Column({ type: 'varchar', length: 512, name: 'original_filename' })
  originalFilename: string;

  @Column({ type: 'varchar', length: 255, name: 'mime_type', nullable: true })
  mimeType: string | null;

  @Column('text', { array: true, name: 'file_tags', default: '{}' })
  fileTags: string[];

  @Column({ type: 'varchar', length: 16, name: 'bot_verdict' })
  botVerdict: DocumentValidationVerdict;

  @Column({ type: 'real', name: 'bot_confidence' })
  botConfidence: number;

  @Column({ type: 'text', name: 'bot_reason' })
  botReason: string;

  @Column({
    type: 'varchar',
    length: 120,
    name: 'suggested_category',
    nullable: true,
  })
  suggestedCategory: string | null;

  @Column({ type: 'varchar', length: 16, name: 'ai_verdict', nullable: true })
  aiVerdict: DocumentValidationVerdict | null;

  @Column({ type: 'text', name: 'ai_reason', nullable: true })
  aiReason: string | null;

  /** Last AI failure for this finding; it is retried on the next audit. */
  @Column({ type: 'text', name: 'ai_error', nullable: true })
  aiError: string | null;

  @Column('uuid', { name: 'ai_run_id', nullable: true })
  aiRunId: string | null;

  @Column({ type: 'timestamp', name: 'ai_checked_at', nullable: true })
  aiCheckedAt: Date | null;

  @Column({ type: 'varchar', length: 24, name: 'review_status' })
  reviewStatus: DocumentValidationReviewStatus;

  /** Which check sent this finding to human review. */
  @Column({ type: 'varchar', length: 8, name: 'flagged_by', nullable: true })
  flaggedBy: DocumentValidationFlaggedBy | null;

  @Column('uuid', { name: 'reviewed_by', nullable: true })
  reviewedBy: string | null;

  @Column({ type: 'timestamp', name: 'reviewed_at', nullable: true })
  reviewedAt: Date | null;

  @Column({ type: 'text', name: 'review_notes', nullable: true })
  reviewNotes: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
