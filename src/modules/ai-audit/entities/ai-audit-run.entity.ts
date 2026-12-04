import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import {
  AiAuditPeriodType,
  AiAuditRunStatus,
  AiAuditTrigger,
} from '../ai-audit.constants';
import { AiAuditResult } from './ai-audit-result.entity';

export interface AiAuditRunSummary {
  totalDecisions: number;
  reviewed: number;
  pending: number;
  truePositives: number;
  falsePositives: number;
  trueNegatives: number;
  falseNegatives: number;
  errors: number;
  overallAccuracy: number | null;
  previousOverallAccuracy: number | null;
  accuracyDelta: number | null;
  findingCount: number;
  warningCount: number;
  criticalCount: number;
  emailedTo?: number;
}

@Entity({ name: 'ai_audit_runs' })
@Index('UQ_ai_audit_runs_org_period', ['orgId', 'periodType', 'periodStart'], {
  unique: true,
})
export class AiAuditRun {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ type: 'varchar', length: 16, name: 'period_type' })
  periodType: AiAuditPeriodType;

  @Column({ type: 'timestamp', name: 'period_start' })
  periodStart: Date;

  @Column({ type: 'timestamp', name: 'period_end' })
  periodEnd: Date;

  @Column({ type: 'varchar', length: 16, default: AiAuditRunStatus.RUNNING })
  status: AiAuditRunStatus;

  @Column({ type: 'varchar', length: 16, default: AiAuditTrigger.SCHEDULED })
  trigger: AiAuditTrigger;

  @Column('uuid', { name: 'triggered_by_user_id', nullable: true })
  triggeredByUserId: string | null;

  @Column({ type: 'int', default: 1 })
  attempts: number;

  @Column({ type: 'timestamp', name: 'started_at', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamp', name: 'completed_at', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'text', name: 'error_message', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'jsonb', nullable: true })
  summary: AiAuditRunSummary | null;

  @OneToMany(() => AiAuditResult, (result) => result.run)
  results: AiAuditResult[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
