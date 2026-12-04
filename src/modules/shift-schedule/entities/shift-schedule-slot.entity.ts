import { User } from '@modules/user/entities/user.entity';
import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ShiftSchedule } from './shift-schedule.entity';

@Entity({ name: 'shift_schedule_slots' })
export class ShiftScheduleSlot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'schedule_id' })
  scheduleId: string;

  @ManyToOne(() => ShiftSchedule, (schedule) => schedule.slots, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'schedule_id' })
  schedule: ShiftSchedule;

  @Column('uuid', { name: 'dsp_id' })
  dspId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dsp_id' })
  dsp: User;

  @Column({ type: 'smallint', name: 'slot_order' })
  slotOrder: number;
}
