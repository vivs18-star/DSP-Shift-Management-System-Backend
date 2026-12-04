import { Patient } from '@modules/patient/entities/patient.entity';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Reminder } from './reminder.entity';

@Entity({ name: 'client_reminder_assignments' })
export class ClientReminderAssignment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'patient_id' })
  clientId: string;

  @Column('uuid', { name: 'reminder_id' })
  reminderId: string;

  @Column({ type: 'boolean', name: 'beginning_of_shift', default: false })
  beginningOfShift: boolean;

  @Column({ type: 'boolean', name: 'end_of_shift', default: false })
  endOfShift: boolean;

  @Column({ type: 'int', name: 'interval_hours', nullable: true })
  intervalHours: number | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;

  @ManyToOne(() => Reminder, (reminder) => reminder.assignments, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'reminder_id' })
  reminder: Reminder;
}
