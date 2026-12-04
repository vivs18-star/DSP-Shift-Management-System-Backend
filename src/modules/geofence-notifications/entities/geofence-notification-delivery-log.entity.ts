import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { GeofenceNotificationChannel } from '../geofence-notification.types';

@Entity({ name: 'geofence_notification_delivery_logs' })
@Index('IDX_geofence_notification_delivery_lookup', [
  'settingId',
  'recipientUserId',
  'channel',
  'sentAt',
])
export class GeofenceNotificationDeliveryLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'setting_id' })
  settingId: string;

  @Column('uuid', { name: 'visit_id', nullable: true })
  visitId: string | null;

  @Column('uuid', { name: 'recipient_user_id' })
  recipientUserId: string;

  @Column({ type: 'varchar', length: 16 })
  channel: GeofenceNotificationChannel;

  @CreateDateColumn({ name: 'sent_at' })
  sentAt: Date;
}
