import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AiAuditCategory } from '../ai-audit.constants';
import type { AiAuditFinding } from '../ai-audit.metrics';
import { AiAuditRun } from './ai-audit-run.entity';

/**
 * Postgres returns `double precision` as a JS number, so no transformer is
 * needed; nullable because a metric is undefined when its denominator is 0.
 */
const metricColumn = (name: string) =>
  Column({ type: 'double precision', name, nullable: true });

@Entity({ name: 'ai_audit_results' })
@Index('UQ_ai_audit_results_run_category', ['runId', 'category'], {
  unique: true,
})
export class AiAuditResult {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'run_id' })
  runId: string;

  @ManyToOne(() => AiAuditRun, (run) => run.results, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'run_id' })
  run: AiAuditRun;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({ type: 'varchar', length: 32 })
  category: AiAuditCategory;

  @Column({ type: 'int', name: 'total_decisions', default: 0 })
  totalDecisions: number;

  @Column({ type: 'int', default: 0 })
  reviewed: number;

  @Column({ type: 'int', default: 0 })
  pending: number;

  @Column({ type: 'int', name: 'true_positives', default: 0 })
  truePositives: number;

  @Column({ type: 'int', name: 'false_positives', default: 0 })
  falsePositives: number;

  @Column({ type: 'int', name: 'true_negatives', default: 0 })
  trueNegatives: number;

  @Column({ type: 'int', name: 'false_negatives', default: 0 })
  falseNegatives: number;

  @Column({ type: 'int', default: 0 })
  edited: number;

  @Column({ type: 'int', default: 0 })
  errors: number;

  @metricColumn('accuracy')
  accuracy: number | null;

  @metricColumn('precision')
  precision: number | null;

  @metricColumn('recall')
  recall: number | null;

  @metricColumn('f1_score')
  f1Score: number | null;

  @metricColumn('false_positive_rate')
  falsePositiveRate: number | null;

  @metricColumn('false_negative_rate')
  falseNegativeRate: number | null;

  @metricColumn('false_discovery_rate')
  falseDiscoveryRate: number | null;

  @metricColumn('edit_rate')
  editRate: number | null;

  @metricColumn('review_coverage')
  reviewCoverage: number | null;

  @metricColumn('error_rate')
  errorRate: number | null;

  @metricColumn('previous_accuracy')
  previousAccuracy: number | null;

  @metricColumn('accuracy_delta')
  accuracyDelta: number | null;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  findings: AiAuditFinding[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
