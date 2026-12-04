import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { AiSuggestion } from './ai-suggestion.entity';

export enum AiSuggestionEventType {
  GENERATED = 'GENERATED',
  ACCEPTED = 'ACCEPTED',
  EDITED = 'EDITED',
  REJECTED = 'REJECTED',
  ESCALATED = 'ESCALATED',
  ASSIGNED = 'ASSIGNED',
  UNRESOLVED = 'UNRESOLVED',
  INCIDENT_RAISED = 'INCIDENT_RAISED',
  INCIDENT_ACKNOWLEDGED = 'INCIDENT_ACKNOWLEDGED',
  INCIDENT_REVIEWED = 'INCIDENT_REVIEWED',
  INCIDENT_DISMISSED = 'INCIDENT_DISMISSED',
}

@Entity({ name: 'ai_suggestion_events' })
export class AiSuggestionEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'suggestion_id' })
  suggestionId: string;

  @ManyToOne(() => AiSuggestion, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'suggestion_id' })
  suggestion: AiSuggestion;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column({ type: 'varchar', length: 32, name: 'event_type' })
  eventType: AiSuggestionEventType;

  @Column('uuid', { name: 'actor_user_id', nullable: true })
  actorUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'actor_user_id' })
  actorUser: User | null;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
