import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { BlackoutTime } from './blackout-time.entity';
import { BlackoutExceptionStatus } from './blackout-exception-status.enum';

@Entity({ name: 'blackout_exception_requests' })
export class BlackoutExceptionRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'blackout_id' })
  blackoutId: string;

  @ManyToOne(() => BlackoutTime, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'blackout_id' })
  blackout: BlackoutTime;

  @Column('uuid', { name: 'client_id' })
  clientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'client_id' })
  client: Patient;

  @Column('uuid', { name: 'dsp_id' })
  dspId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dsp_id' })
  dsp: User;

  @Column({ type: 'text' })
  explanation: string;

  @Column({
    type: 'varchar',
    length: 20,
    default: BlackoutExceptionStatus.PENDING,
  })
  status: BlackoutExceptionStatus;

  @Column({ type: 'text', name: 'denial_reason', nullable: true })
  denialReason: string | null;

  @Column('uuid', { name: 'visit_id', nullable: true })
  visitId: string | null;

  @ManyToOne(() => Visit, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit | null;

  @Column({ type: 'timestamptz', name: 'consumed_at', nullable: true })
  consumedAt: Date | null;

  @Column({ type: 'varchar', length: 64, name: 'resolve_token' })
  resolveToken: string;

  @Column({ type: 'timestamptz', name: 'token_expires_at' })
  tokenExpiresAt: Date;

  @Column('uuid', { name: 'resolved_by', nullable: true })
  resolvedBy: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'resolved_by' })
  resolvedByUser: User | null;

  @Column({ type: 'timestamptz', name: 'resolved_at', nullable: true })
  resolvedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
