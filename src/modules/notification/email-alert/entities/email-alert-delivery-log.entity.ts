import { User } from '@modules/user/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { EmailAlertDeliveryStatus } from '../email-alert.types';
import { EmailAlertConfig } from './email-alert-config.entity';

@Entity({ name: 'email_alert_delivery_logs' })
export class EmailAlertDeliveryLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'email_alert_config_id' })
  emailAlertConfigId: string;

  @ManyToOne(() => EmailAlertConfig, (config) => config.deliveryLogs, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'email_alert_config_id' })
  emailAlertConfig: EmailAlertConfig;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'user_id', nullable: true })
  userId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user: User | null;

  @Column({ type: 'varchar', length: 150 })
  email: string;

  @Column({
    type: 'varchar',
    length: 30,
    default: EmailAlertDeliveryStatus.PENDING,
  })
  status: EmailAlertDeliveryStatus;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ name: 'scheduled_for', type: 'timestamp', nullable: true })
  scheduledFor: Date | null;

  @Column({ name: 'sent_at', type: 'timestamp', nullable: true })
  sentAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
