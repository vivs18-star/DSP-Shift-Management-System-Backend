import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CareSession } from './care-session.entity';
import { StaffingRatio } from './care-staffing-interval.entity';
import { Visit } from './visit.entity';
import { User } from '@modules/user/entities/user.entity';

export enum ConfirmationRole {
  EXISTING_DSP = 'EXISTING_DSP',
  INCOMING_DSP = 'INCOMING_DSP',
}

export enum ConfirmationResponse {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  DENIED = 'DENIED',
  TIMED_OUT = 'TIMED_OUT',
}

@Entity({ name: 'two_to_one_confirmations' })
export class TwoToOneConfirmation {
  /** Derived for the confirmation UI; not a persisted column. */
  staffingRatio?: StaffingRatio;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'care_session_id' })
  careSessionId: string;

  @ManyToOne(() => CareSession, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'care_session_id' })
  careSession: CareSession;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column('uuid', { name: 'dsp_id' })
  dspId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dsp_id' })
  dsp: User;

  @Column({ type: 'varchar', length: 20, name: 'role' })
  role: ConfirmationRole;

  @Column({
    type: 'varchar',
    length: 20,
    default: ConfirmationResponse.PENDING,
  })
  response: ConfirmationResponse;

  @Column({ type: 'timestamp', name: 'deadline_at' })
  deadlineAt: Date;

  @Column({ type: 'timestamp', name: 'responded_at', nullable: true })
  respondedAt: Date | null;

  @Column({
    type: 'boolean',
    name: 'escalated_to_admin',
    default: false,
  })
  escalatedToAdmin: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
