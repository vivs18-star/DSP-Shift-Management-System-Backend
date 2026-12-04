import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DspAvailability } from './dsp-availability.entity';
import { DspAvailabilityInterval } from './dsp-availability-interval.entity';

@Entity({ name: 'dsp_availability_days' })
export class DspAvailabilityDay {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'availability_id' })
  availabilityId: string;

  @ManyToOne(() => DspAvailability, (availability) => availability.days, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'availability_id' })
  availability: DspAvailability;

  /** 0 = Sunday … 6 = Saturday (matches JS Date.getDay). */
  @Column({ type: 'smallint', name: 'day_of_week' })
  dayOfWeek: number;

  @Column({ type: 'boolean', name: 'is_active', default: false })
  isActive: boolean;

  @OneToMany(() => DspAvailabilityInterval, (interval) => interval.day, {
    cascade: true,
  })
  intervals: DspAvailabilityInterval[];
}
