import { Organization } from '@modules/organization/entities/organization.entity';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { EmailAlertFrequencyType } from '../email-alert.types';
import type { EmailAlertFrequencyConfig } from '../email-alert.types';
import { EmailAlertDeliveryLog } from './email-alert-delivery-log.entity';

@Entity({ name: 'email_alert_configs' })
export class EmailAlertConfig {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ name: 'template_id', type: 'uuid', nullable: true })
  templateId: string | null;

  @Column({ type: 'varchar', length: 200 })
  subject: string;

  @Column({ type: 'text' })
  body: string;

  @Column('uuid', {
    name: 'manual_user_ids',
    array: true,
    default: () => "'{}'",
  })
  manualUserIds: string[];

  @Column('uuid', {
    name: 'manual_role_ids',
    array: true,
    default: () => "'{}'",
  })
  manualRoleIds: string[];

  @Column('uuid', {
    name: 'manual_tag_ids',
    array: true,
    default: () => "'{}'",
  })
  manualTagIds: string[];

  @Column({ name: 'is_active', type: 'boolean', default: false })
  isActive: boolean;

  @Column({
    name: 'frequency_type',
    type: 'varchar',
    length: 30,
    default: EmailAlertFrequencyType.RECURRING,
  })
  frequencyType: EmailAlertFrequencyType;

  @Column({
    name: 'frequency_config',
    type: 'jsonb',
    default: () => "'{}'",
  })
  frequencyConfig: EmailAlertFrequencyConfig;

  @Column({ name: 'last_executed_at', type: 'timestamp', nullable: true })
  lastExecutedAt: Date | null;

  @Column({
    type: 'decimal',
    name: 'low_hours_threshold',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  lowHoursThreshold: number | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;

  @Column({ name: 'information_leaving_org', type: 'boolean', default: false })
  informationLeavingOrg: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;

  @OneToMany(() => EmailAlertDeliveryLog, (log) => log.emailAlertConfig)
  deliveryLogs: EmailAlertDeliveryLog[];
}
