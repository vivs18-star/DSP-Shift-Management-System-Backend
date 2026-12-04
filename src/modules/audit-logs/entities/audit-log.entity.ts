import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from '@modules/user/entities/user.entity';
import { Organization } from '@modules/organization/entities/organization.entity';

@Entity('audit_logs')
@Index('IDX_audit_logs_org_created_at', ['orgId', 'createdAt'])
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'service_name', length: 50, nullable: true })
  serviceName: string;

  @Column({ name: 'operation_type', length: 100, nullable: true })
  operationType: string;

  @Column({ name: 'request_url', type: 'text', nullable: true })
  requestUrl: string;

  @Column({ name: 'request_method', length: 10, nullable: true })
  requestMethod: string;

  @Column({ name: 'request_headers', type: 'jsonb', nullable: true })
  requestHeaders: any;

  @Column({ name: 'request_body', type: 'text', nullable: true })
  requestBody: string;

  @Column({ name: 'response_status_code', type: 'int', nullable: true })
  responseStatusCode: number;

  @Column({ name: 'response_headers', type: 'jsonb', nullable: true })
  responseHeaders: any;

  @Column({ name: 'response_body', type: 'text', nullable: true })
  responseBody: string;

  @Column({ type: 'boolean', default: false })
  success: boolean;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string;

  @Column({ name: 'error_code', type: 'varchar', length: 80, nullable: true })
  errorCode: string;

  @Column({ name: 'duration_ms', type: 'int', nullable: true })
  durationMs: number;

  @Column({ name: 'actor_user_id', type: 'uuid', nullable: true })
  actorUserId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'actor_user_id' })
  actorUser: User;

  @Column({ name: 'org_id', type: 'uuid', nullable: true })
  orgId: string;

  @ManyToOne(() => Organization)
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
