import { Organization } from '@modules/organization/entities/organization.entity';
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
import {
  GeofenceNotificationChannel,
  GeofenceNotificationFrequencyKind,
} from '../geofence-notification.types';

@Entity({ name: 'geofence_notification_settings' })
export class GeofenceNotificationSetting {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column('uuid', { name: 'dsp_ids', array: true, default: '{}' })
  dspIds: string[];

  @Column('uuid', { name: 'user_ids', array: true, default: '{}' })
  userIds: string[];

  @Column('uuid', { name: 'group_ids', array: true, default: '{}' })
  groupIds: string[];

  @Column({
    type: 'varchar',
    array: true,
    default: '{EMAIL}',
  })
  channels: GeofenceNotificationChannel[];

  @Column({
    name: 'frequency_kind',
    type: 'varchar',
    length: 32,
    default: GeofenceNotificationFrequencyKind.ONCE_PER_SHIFT,
  })
  frequencyKind: GeofenceNotificationFrequencyKind;

  @Column({ name: 'interval_hours', type: 'int', nullable: true })
  intervalHours: number | null;

  @Column({ name: 'times_per_day', type: 'int', nullable: true })
  timesPerDay: number | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @Column({ type: 'uuid', name: 'deleted_by', nullable: true })
  deletedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;
}
