import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { HelpChatSession } from '@modules/help-chat/entities/help-chat-session.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';

export enum LlmUsageRequestStatus {
  SUCCESS = 'success',
  FAILURE = 'failure',
  TIMEOUT = 'timeout',
}

@Entity({ name: 'llm_usage_records' })
@Index('IDX_llm_usage_records_org_requested_at', ['orgId', 'requestedAt'])
@Index('IDX_llm_usage_records_feature_requested_at', ['feature', 'requestedAt'])
@Index('IDX_llm_usage_records_provider_model_requested_at', [
  'provider',
  'modelId',
  'requestedAt',
])
export class LlmUsageRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'org_id', type: 'uuid', nullable: true })
  orgId: string | null;

  @ManyToOne(() => Organization, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'org_id' })
  organization: Organization | null;

  @Column({ name: 'help_chat_session_id', type: 'uuid', nullable: true })
  helpChatSessionId: string | null;

  @ManyToOne(() => HelpChatSession, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'help_chat_session_id' })
  helpChatSession: HelpChatSession | null;

  @Column({ name: 'visit_id', type: 'uuid', nullable: true })
  visitId: string | null;

  @ManyToOne(() => Visit, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit | null;

  @Column({ name: 'caller_user_id', type: 'uuid', nullable: true })
  callerUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'caller_user_id' })
  callerUser: User | null;

  @Column({ type: 'varchar', length: 32 })
  provider: string;

  @Column({ name: 'model_id', type: 'varchar', length: 255 })
  modelId: string;

  @Column({ type: 'varchar', length: 64 })
  feature: string;

  @Column({ name: 'input_tokens', type: 'int', nullable: true })
  inputTokens: number | null;

  @Column({ name: 'output_tokens', type: 'int', nullable: true })
  outputTokens: number | null;

  @Column({ name: 'total_tokens', type: 'int', nullable: true })
  totalTokens: number | null;

  @Column({ name: 'cache_read_input_tokens', type: 'int', nullable: true })
  cacheReadInputTokens: number | null;

  @Column({ name: 'cache_write_input_tokens', type: 'int', nullable: true })
  cacheWriteInputTokens: number | null;

  @Column({ name: 'request_status', type: 'varchar', length: 16 })
  requestStatus: LlmUsageRequestStatus;

  @Column({ name: 'duration_ms', type: 'int', nullable: true })
  durationMs: number | null;

  @Column({ name: 'requested_at', type: 'timestamptz' })
  requestedAt: Date;

  @Column({
    name: 'correlation_id',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  correlationId: string | null;

  @Column({
    name: 'estimated_input_cost',
    type: 'numeric',
    precision: 14,
    scale: 8,
    nullable: true,
  })
  estimatedInputCost: string | null;

  @Column({
    name: 'estimated_output_cost',
    type: 'numeric',
    precision: 14,
    scale: 8,
    nullable: true,
  })
  estimatedOutputCost: string | null;

  @Column({
    name: 'estimated_total_cost',
    type: 'numeric',
    precision: 14,
    scale: 8,
    nullable: true,
  })
  estimatedTotalCost: string | null;

  @Column({ type: 'varchar', length: 3, nullable: true, default: 'USD' })
  currency: string | null;

  @Column({
    name: 'pricing_version',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  pricingVersion: string | null;

  @Column({
    name: 'error_category',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  errorCategory: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
