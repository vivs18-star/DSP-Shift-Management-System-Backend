import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { REMAINING_HOURS_IN_APP_CHANNEL } from '../remaining-hours-alert.types';

@Entity({ name: 'remaining_hours_alert_delivery_logs' })
@Index('IDX_remaining_hours_alert_delivery_lookup', [
  'settingId',
  'patientId',
  'thresholdHours',
  'recipientUserId',
  'channel',
  'sentAt',
])
export class RemainingHoursAlertDeliveryLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'setting_id' })
  settingId: string;

  @Column('uuid', { name: 'patient_id' })
  patientId: string;

  @Column('numeric', { name: 'threshold_hours', precision: 10, scale: 2 })
  thresholdHours: number;

  @Column('varchar', { name: 'month_key', length: 7 })
  monthKey: string;

  @Column('uuid', { name: 'visit_id', nullable: true })
  visitId: string | null;

  @Column('uuid', { name: 'recipient_user_id' })
  recipientUserId: string;

  @Column({ type: 'varchar', length: 16 })
  channel: typeof REMAINING_HOURS_IN_APP_CHANNEL;

  @Column('numeric', {
    name: 'remaining_hours_at_send',
    precision: 10,
    scale: 2,
  })
  remainingHoursAtSend: number;

  @CreateDateColumn({ name: 'sent_at' })
  sentAt: Date;
}
