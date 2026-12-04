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
import {
  DeveloperCredentialEnvironment,
  DeveloperCredentialRevokedReason,
  DeveloperCredentialStatus,
} from '../developer-applications.constants';
import { DeveloperApplication } from './developer-application.entity';

@Entity({ name: 'developer_application_credentials' })
@Index('IDX_developer_application_credentials_app_env_status', [
  'applicationId',
  'environment',
  'status',
])
@Index(
  'UQ_developer_application_credentials_one_active',
  ['applicationId', 'environment'],
  { unique: true, where: `"status" = 'ACTIVE'` },
)
export class DeveloperApplicationCredential {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'application_id' })
  applicationId: string;

  @ManyToOne(() => DeveloperApplication, (app) => app.credentials, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'application_id' })
  application: DeveloperApplication;

  /** Denormalized trusted org id, so auth never trusts caller input. */
  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('varchar', {
    length: 16,
    default: DeveloperCredentialEnvironment.SANDBOX,
  })
  environment: DeveloperCredentialEnvironment;

  /** Non-secret key id (`rg_sandbox_<hex>`), unique, used for lookup. */
  @Column('varchar', { name: 'key_prefix', length: 64, unique: true })
  keyPrefix: string;

  /** SHA-256 of the full key. The plaintext is never stored or returned. */
  @Column('varchar', { name: 'secret_hash', length: 64 })
  secretHash: string;

  @Column('varchar', { length: 16, default: DeveloperCredentialStatus.ACTIVE })
  status: DeveloperCredentialStatus;

  @Column('varchar', { name: 'revoked_reason', length: 16, nullable: true })
  revokedReason: DeveloperCredentialRevokedReason | null;

  @Column('timestamptz', { name: 'revoked_at', nullable: true })
  revokedAt: Date | null;

  @Column('uuid', { name: 'revoked_by', nullable: true })
  revokedBy: string | null;

  @Column('timestamptz', { name: 'last_used_at', nullable: true })
  lastUsedAt: Date | null;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
