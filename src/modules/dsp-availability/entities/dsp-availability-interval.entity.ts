import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DspAvailabilityDay } from './dsp-availability-day.entity';

@Entity({ name: 'dsp_availability_intervals' })
export class DspAvailabilityInterval {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'day_id' })
  dayId: string;

  @ManyToOne(() => DspAvailabilityDay, (day) => day.intervals, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'day_id' })
  day: DspAvailabilityDay;

  @Column({ type: 'time', name: 'start_time' })
  startTime: string;

  @Column({ type: 'time', name: 'end_time' })
  endTime: string;
}
