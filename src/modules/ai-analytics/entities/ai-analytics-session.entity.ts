import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type AiAnalyticsChatTurn = {
  role: 'user' | 'assistant' | 'system';
  content: string;
};

export type AiAnalyticsPageMessage = {
  id: string;
  role: 'user' | 'assistant';
  question: string;
  response: Record<string, unknown>;
  createdAt: string;
};

@Entity('ai_analytics_sessions')
@Index(['orgId', 'userId', 'conversationId'], { unique: true })
@Index(['expiresAt'])
export class AiAnalyticsSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'conversation_id', type: 'varchar', length: 128, default: 'default' })
  conversationId: string;

  @Column({ type: 'jsonb', default: [] })
  messages: AiAnalyticsChatTurn[];

  @Column({ name: 'page_context', type: 'jsonb', default: [] })
  pageContext: AiAnalyticsPageMessage[];

  @Column({ name: 'expires_at', type: 'timestamp' })
  expiresAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
