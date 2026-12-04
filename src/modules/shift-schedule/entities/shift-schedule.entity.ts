import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ShiftScheduleSlot } from './shift-schedule-slot.entity';
import { ShiftScheduleException } from './shift-schedule-exception.entity';
import type { ShiftScheduleRecurrence } from '../shift-schedule.types';

@Entity({ name: 'shift_schedules' })
export class ShiftSchedule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'client_id' })
  clientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'client_id' })
  client: Patient;

  @Column({ type: 'time', name: 'start_time' })
  startTime: string;

  @Column({ type: 'time', name: 'end_time' })
  endTime: string;

  @Column({ type: 'jsonb' })
  recurrence: ShiftScheduleRecurrence;

  @Column({
    type: 'varchar',
    name: 'service_type',
    length: 100,
    nullable: true,
  })
  serviceType: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'varchar', length: 20, default: 'ACTIVE' })
  status: string;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdBy: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by' })
  creator: User | null;

  @OneToMany(() => ShiftScheduleSlot, (slot) => slot.schedule, {
    cascade: true,
  })
  slots: ShiftScheduleSlot[];

  @OneToMany(() => ShiftScheduleException, (ex) => ex.schedule, {
    cascade: true,
  })
  exceptions: ShiftScheduleException[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
