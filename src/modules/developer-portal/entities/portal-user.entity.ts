import { Organization } from '@modules/organization/entities/organization.entity';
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
import { PortalRole, PortalUserStatus } from '../developer-portal.constants';

/**
 * Developer Portal account. Kept apart from DSP/Admin `users` so the two
 * products never share credentials, roles or sessions. External accounts link
 * to exactly one existing organization (`organizations.id`).
 */
@Entity({ name: 'portal_users' })
@Index('IDX_portal_users_org_status', ['orgId', 'status'])
export class PortalUser {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('UQ_portal_users_email', { unique: true })
  @Column('varchar', { length: 255 })
  email: string;

  @Column('varchar', { name: 'password_hash', length: 255, select: false })
  passwordHash: string;

  @Column('varchar', { name: 'first_name', length: 100, nullable: true })
  firstName: string | null;

  @Column('varchar', { name: 'last_name', length: 100, nullable: true })
  lastName: string | null;

  @Column('varchar', { length: 40, default: PortalRole.DEVELOPER })
  role: PortalRole;

  @Column('varchar', {
    length: 30,
    default: PortalUserStatus.PENDING_APPROVAL,
  })
  status: PortalUserStatus;

  /** Single organization for the account; null only for ALTIS_SYSTEM_ADMIN. */
  @Column('uuid', { name: 'org_id', nullable: true })
  orgId: string | null;

  @ManyToOne(() => Organization, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'org_id' })
  organization?: Organization | null;

  @Column('uuid', { name: 'status_changed_by', nullable: true })
  statusChangedBy: string | null;

  @Column('timestamp', { name: 'status_changed_at', nullable: true })
  statusChangedAt: Date | null;

  @Column('timestamp', { name: 'last_login_at', nullable: true })
  lastLoginAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
