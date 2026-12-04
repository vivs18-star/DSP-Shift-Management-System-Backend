import { User } from '@modules/user/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { HelpChatSession } from './help-chat-session.entity';

export enum HelpChatMessageRole {
  USER = 'USER',
  ASSISTANT = 'ASSISTANT',
  SYSTEM = 'SYSTEM',
  STAFF = 'STAFF',
}

@Entity({ name: 'help_chat_messages' })
export class HelpChatMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'session_id', type: 'uuid' })
  sessionId: string;

  @ManyToOne(() => HelpChatSession, (session) => session.messages, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'session_id' })
  session: HelpChatSession;

  @Column({
    type: 'enum',
    enum: HelpChatMessageRole,
    enumName: 'help_chat_message_role_enum',
  })
  role: HelpChatMessageRole;

  @Column({ type: 'text' })
  content: string;

  @Column({ name: 'author_user_id', type: 'uuid', nullable: true })
  authorUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'author_user_id' })
  authorUser: User | null;

  @Column({ type: 'boolean', default: true })
  grounded: boolean;

  @Column({
    name: 'confidence_score',
    type: 'numeric',
    nullable: true,
  })
  confidenceScore: number | null;

  @Column({ name: 'fallback_reason', type: 'text', nullable: true })
  fallbackReason: string | null;

  @Column({ name: 'provider_request_id', type: 'text', nullable: true })
  providerRequestId: string | null;

  @Column({ name: 'agent_name', type: 'text', nullable: true })
  agentName: string | null;

  @Column({ name: 'requires_confirmation', type: 'boolean', nullable: true })
  requiresConfirmation: boolean | null;

  @Column({
    name: 'tools_used',
    type: 'jsonb',
    array: false,
    nullable: true,
  })
  toolsUsed: string[] | null;

  @Column({ name: 'escalated', type: 'boolean', default: false })
  escalated: boolean;

  @Column({ name: 'support_ticket_id', type: 'uuid', nullable: true })
  supportTicketId: string | null;

  @Column({ name: 'support_ticket_number', type: 'varchar', nullable: true })
  supportTicketNumber: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
