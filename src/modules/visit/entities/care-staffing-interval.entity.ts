import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
} from 'typeorm';
import { CareSession } from './care-session.entity';

export enum StaffingRatio {
  ONE_TO_ONE = 'ONE_TO_ONE',
  TWO_TO_ONE = 'TWO_TO_ONE',
  THREE_TO_ONE = 'THREE_TO_ONE',
}

export enum StaffingProvider {
  INTERNAL = 'INTERNAL',
  EXTERNAL = 'EXTERNAL',
}

@Entity({ name: 'care_staffing_intervals' })
export class CareStaffingInterval {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'care_session_id' })
  careSessionId: string;

  @ManyToOne(() => CareSession, (s) => s.intervals, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'care_session_id' })
  careSession: CareSession;

  @Column({ type: 'varchar', length: 20 })
  ratio: StaffingRatio;

  @Column({
    type: 'varchar',
    length: 20,
    default: StaffingProvider.INTERNAL,
  })
  provider: StaffingProvider;

  @Column({ type: 'timestamp', name: 'started_at' })
  startedAt: Date;

  @Column({ type: 'timestamp', name: 'ended_at', nullable: true })
  endedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
