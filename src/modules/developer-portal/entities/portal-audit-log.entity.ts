import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** Append-only audit trail for privileged Developer Portal actions. */
@Entity({ name: 'portal_audit_logs' })
@Index('IDX_portal_audit_logs_target_org_created', ['targetOrgId', 'createdAt'])
export class PortalAuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'actor_portal_user_id' })
  actorPortalUserId: string;

  @Column('varchar', { name: 'actor_role', length: 40 })
  actorRole: string;

  /** Session org of the actor (null for the internal Altis role). */
  @Column('uuid', { name: 'actor_org_id', nullable: true })
  actorOrgId: string | null;

  @Column('varchar', { length: 80 })
  action: string;

  @Column('uuid', { name: 'target_org_id', nullable: true })
  targetOrgId: string | null;

  @Column('uuid', { name: 'target_portal_user_id', nullable: true })
  targetPortalUserId: string | null;

  /** True when the actor acted on an org other than their session org. */
  @Column('boolean', { name: 'cross_org', default: false })
  crossOrg: boolean;

  @Column('jsonb', { nullable: true })
  details: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
