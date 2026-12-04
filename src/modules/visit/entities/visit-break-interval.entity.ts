import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { Visit } from './visit.entity';

export enum VisitBreakType {
  LUNCH = 'LUNCH',
  BREAK = 'BREAK',
  ADMIN = 'ADMIN',
}

@Entity({ name: 'visit_break_intervals' })
export class VisitBreakInterval {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'visit_id', type: 'uuid' })
  visitId: string;

  @ManyToOne(() => Visit, (visit) => visit.breakIntervals, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column({ type: 'varchar', length: 20 })
  type: VisitBreakType;

  @Column({ name: 'started_at', type: 'timestamp' })
  startedAt: Date;

  @Column({ name: 'ended_at', type: 'timestamp' })
  endedAt: Date;

  @Column({ name: 'start_latitude', type: 'varchar', nullable: true })
  startLatitude: string | null;

  @Column({ name: 'start_longitude', type: 'varchar', nullable: true })
  startLongitude: string | null;

  @Column({ name: 'end_latitude', type: 'varchar', nullable: true })
  endLatitude: string | null;

  @Column({ name: 'end_longitude', type: 'varchar', nullable: true })
  endLongitude: string | null;

  @Column({ name: 'start_ip_address', type: 'varchar', nullable: true })
  startIpAddress: string | null;

  @Column({ name: 'end_ip_address', type: 'varchar', nullable: true })
  endIpAddress: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;
}
