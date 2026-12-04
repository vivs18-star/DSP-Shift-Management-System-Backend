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
import { RemainingHoursAlertFrequencyKind } from '../remaining-hours-alert.types';

@Entity({ name: 'remaining_hours_alert_settings' })
export class RemainingHoursAlertSetting {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({
    name: 'warning_thresholds',
    type: 'numeric',
    array: true,
    default: '{}',
  })
  warningThresholds: number[];

  @Column({
    type: 'varchar',
    array: true,
    default: '{IN_APP}',
  })
  channels: string[];

  @Column({
    name: 'frequency_kind',
    type: 'varchar',
    length: 32,
    default: RemainingHoursAlertFrequencyKind.ONCE_PER_SHIFT,
  })
  frequencyKind: RemainingHoursAlertFrequencyKind;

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
