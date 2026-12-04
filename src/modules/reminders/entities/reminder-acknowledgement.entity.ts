import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { ClientReminderAssignment } from './client-reminder-assignment.entity';
import { Reminder } from './reminder.entity';

export enum ReminderOccurrenceType {
  SHIFT_START = 'SHIFT_START',
  SHIFT_END = 'SHIFT_END',
  INTERVAL = 'INTERVAL',
}

@Entity({ name: 'reminder_acknowledgements' })
@Unique('UQ_reminder_ack_occurrence', [
  'dspId',
  'visitId',
  'assignmentId',
  'occurrenceKey',
])
export class ReminderAcknowledgement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'reminder_id' })
  reminderId: string;

  @Column('uuid', { name: 'assignment_id' })
  assignmentId: string;

  @Column('uuid', { name: 'patient_id' })
  clientId: string;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @Column('uuid', { name: 'dsp_id' })
  dspId: string;

  @Column({ type: 'varchar', length: 30, name: 'occurrence_type' })
  occurrenceType: ReminderOccurrenceType;

  @Column({ type: 'varchar', length: 120, name: 'occurrence_key' })
  occurrenceKey: string;

  @Column({ type: 'timestamp', name: 'acknowledged_at' })
  acknowledgedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @ManyToOne(() => Reminder, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reminder_id' })
  reminder: Reminder;

  @ManyToOne(() => ClientReminderAssignment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'assignment_id' })
  assignment: ClientReminderAssignment;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: Patient;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dsp_id' })
  dsp: User;
}
