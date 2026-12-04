import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { HelpChatMessage } from './help-chat-message.entity';

export enum HelpChatSessionStatus {
  ACTIVE = 'ACTIVE',
  ENDED = 'ENDED',
}

@Entity({ name: 'help_chat_sessions' })
export class HelpChatSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({
    type: 'enum',
    enum: HelpChatSessionStatus,
    default: HelpChatSessionStatus.ACTIVE,
  })
  status: HelpChatSessionStatus;

  /** True after Live Support handoff — user talks to staff via linked ticket. */
  @Column({ name: 'human_handoff_active', type: 'boolean', default: false })
  humanHandoffActive: boolean;

  @Column({ name: 'support_ticket_id', type: 'uuid', nullable: true })
  supportTicketId: string | null;

  @Column({ name: 'login_key', type: 'text' })
  loginKey: string;

  @Column({ name: 'started_at', type: 'timestamptz' })
  startedAt: Date;

  @Column({ name: 'ended_at', type: 'timestamptz', nullable: true })
  endedAt: Date | null;

  @Column({ name: 'last_message_at', type: 'timestamptz', nullable: true })
  lastMessageAt: Date | null;

  @OneToMany(() => HelpChatMessage, (message) => message.session)
  messages: HelpChatMessage[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
