import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ShiftSchedule } from './shift-schedule.entity';

@Entity({ name: 'shift_schedule_exceptions' })
export class ShiftScheduleException {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'schedule_id' })
  scheduleId: string;

  @ManyToOne(() => ShiftSchedule, (schedule) => schedule.exceptions, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'schedule_id' })
  schedule: ShiftSchedule;

  @Column({ type: 'date', name: 'occurrence_date' })
  occurrenceDate: string;

  @Column({ type: 'varchar', length: 20 })
  type: string;

  @Column({ type: 'timestamp', name: 'new_start_at', nullable: true })
  newStartAt: Date | null;

  @Column({ type: 'timestamp', name: 'new_end_at', nullable: true })
  newEndAt: Date | null;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
