import { HelpChatSession } from '@modules/help-chat/entities/help-chat-session.entity';
import { Group } from '@modules/group/entities/group.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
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
import {
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketRoutedTeam,
  SupportTicketSource,
  SupportTicketStatus,
} from '../constants/support-ticket.constants';
import { SupportTicketAttachment } from './support-ticket-attachment.entity';
import { SupportTicketEvent } from './support-ticket-event.entity';
import { SupportTicketInternalNote } from './support-ticket-internal-note.entity';
import { SupportTicketMessage } from './support-ticket-message.entity';

@Entity({ name: 'support_tickets' })
export class SupportTicket {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ name: 'ticket_number', type: 'varchar', length: 32 })
  ticketNumber: string;

  @Column({ type: 'varchar', length: 32, default: SupportTicketSource.MANUAL })
  source: SupportTicketSource;

  @Column({ type: 'varchar', length: 32, default: SupportTicketStatus.OPEN })
  status: SupportTicketStatus;

  @Column({
    type: 'varchar',
    length: 16,
    default: SupportTicketPriority.MEDIUM,
  })
  priority: SupportTicketPriority;

  @Column({
    name: 'issue_category',
    type: 'varchar',
    length: 32,
    nullable: true,
  })
  issueCategory: SupportTicketCategory | null;

  /** AI: BUG | FEATURE | ANSWERABLE */
  @Column({ type: 'varchar', length: 32, nullable: true })
  classification: string | null;

  @Column({ name: 'routed_team', type: 'varchar', length: 32, nullable: true })
  routedTeam: SupportTicketRoutedTeam | null;

  @Column({ type: 'varchar', length: 500 })
  subject: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'requester_user_id', type: 'uuid', nullable: true })
  requesterUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'requester_user_id' })
  requesterUser: User | null;

  @Column({ name: 'created_by_user_id', type: 'uuid', nullable: true })
  createdByUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser: User | null;

  @Column({ name: 'assigned_to_user_id', type: 'uuid', nullable: true })
  assignedToUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assigned_to_user_id' })
  assignedToUser: User | null;

  @Column({ name: 'assigned_to_group_id', type: 'uuid', nullable: true })
  assignedToGroupId: string | null;

  @ManyToOne(() => Group, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assigned_to_group_id' })
  assignedToGroup: Group | null;

  @Column({ name: 'dsp_user_id', type: 'uuid', nullable: true })
  dspUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'dsp_user_id' })
  dspUser: User | null;

  @Column({ name: 'patient_id', type: 'uuid', nullable: true })
  patientId: string | null;

  @ManyToOne(() => Patient, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient | null;

  @Column({ name: 'visit_id', type: 'uuid', nullable: true })
  visitId: string | null;

  @ManyToOne(() => Visit, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit | null;

  @Column({ name: 'help_chat_session_id', type: 'uuid', nullable: true })
  helpChatSessionId: string | null;

  @ManyToOne(() => HelpChatSession, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'help_chat_session_id' })
  helpChatSession: HelpChatSession | null;

  @Column({ name: 'user_name', type: 'text', nullable: true })
  userName: string | null;

  @Column({ name: 'user_email', type: 'text', nullable: true })
  userEmail: string | null;

  @Column({ name: 'escalation_reason', type: 'text', nullable: true })
  escalationReason: string | null;

  /** Shared with the requester when the ticket is resolved or closed. */
  @Column({ type: 'text', nullable: true })
  conclusion: string | null;

  @Column({
    name: 'freshdesk_ticket_id',
    type: 'bigint',
    nullable: true,
    default: 0,
  })
  freshdeskTicketId: string | null;

  @Column({ name: 'ticket_url', type: 'text', nullable: true })
  ticketUrl: string | null;

  @Column({ name: 'github_issue_number', type: 'int', nullable: true })
  githubIssueNumber: number | null;

  @Column({ name: 'github_issue_url', type: 'text', nullable: true })
  githubIssueUrl: string | null;

  @Column({ type: 'jsonb', default: {} })
  metadata: Record<string, unknown>;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({ name: 'reopened_at', type: 'timestamptz', nullable: true })
  reopenedAt: Date | null;

  @OneToMany(() => SupportTicketMessage, (message) => message.ticket)
  messages: SupportTicketMessage[];

  @OneToMany(() => SupportTicketInternalNote, (note) => note.ticket)
  internalNotes: SupportTicketInternalNote[];

  @OneToMany(() => SupportTicketAttachment, (attachment) => attachment.ticket)
  attachments: SupportTicketAttachment[];

  @OneToMany(() => SupportTicketEvent, (event) => event.ticket)
  events: SupportTicketEvent[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;
}
