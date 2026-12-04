import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TimeCardAdjustmentField } from './time-card-adjustment-field.enum';
import { TimeCardAdjustmentRequestSource } from './time-card-adjustment-request-source.enum';
import { TimeCardAdjustmentStatus } from './time-card-adjustment-status.enum';

@Entity({ name: 'time_card_adjustment_requests' })
export class TimeCardAdjustmentRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column('uuid', { name: 'requested_by_user_id' })
  requestedByUserId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'requested_by_user_id' })
  requestedByUser: User;

  @Column({
    name: 'field_to_change',
    type: 'varchar',
    length: 32,
  })
  fieldToChange: TimeCardAdjustmentField;

  @Column({ name: 'requested_value', type: 'jsonb' })
  requestedValue: Record<string, unknown>;

  @Column({ name: 'explanation', type: 'text', nullable: true })
  explanation: string | null;

  @Column({ name: 'time_change_reason', type: 'text', nullable: true })
  timeChangeReason: string | null;

  @Column({
    name: 'request_source',
    type: 'varchar',
    length: 16,
    default: TimeCardAdjustmentRequestSource.MANUAL,
  })
  requestSource: TimeCardAdjustmentRequestSource;

  @Column({
    name: 'status',
    type: 'varchar',
    length: 16,
    default: TimeCardAdjustmentStatus.PENDING,
  })
  status: TimeCardAdjustmentStatus;

  @Column({ name: 'denial_reason', type: 'text', nullable: true })
  denialReason: string | null;

  @Column('uuid', { name: 'resolved_by_user_id', nullable: true })
  resolvedByUserId: string | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'resolved_by_user_id' })
  resolvedByUser: User | null;

  @Column({ name: 'resolved_at', type: 'timestamp', nullable: true })
  resolvedAt: Date | null;

  @Column({ name: 'resolve_token', type: 'varchar', length: 64, unique: true })
  resolveToken: string;

  @Column({ name: 'token_expires_at', type: 'timestamp' })
  tokenExpiresAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
