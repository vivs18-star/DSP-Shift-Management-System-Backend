import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DspAvailability } from './dsp-availability.entity';

@Entity({ name: 'dsp_availability_exclude_dates' })
export class DspAvailabilityExcludeDate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'availability_id' })
  availabilityId: string;

  @ManyToOne(
    () => DspAvailability,
    (availability) => availability.excludeDates,
    {
      onDelete: 'CASCADE',
    },
  )
  @JoinColumn({ name: 'availability_id' })
  availability: DspAvailability;

  @Column({ type: 'date', name: 'exclude_date' })
  excludeDate: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
