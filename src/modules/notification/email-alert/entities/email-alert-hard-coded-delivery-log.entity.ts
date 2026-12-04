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

@Entity({ name: 'email_alert_hard_coded_delivery_logs' })
export class EmailAlertHardCodedDeliveryLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({ name: 'alert_key', type: 'varchar', length: 100 })
  alertKey: string;

  @Column('uuid', { name: 'trigger_batch_id' })
  triggerBatchId: string;

  @Column({ name: 'source_type', type: 'varchar', length: 64, nullable: true })
  sourceType: string | null;

  @Column('uuid', { name: 'source_id', nullable: true })
  sourceId: string | null;

  @Column({ name: 'context', type: 'jsonb', default: () => "'{}'" })
  context: Record<string, string>;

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

  @Column({ name: 'sent_at', type: 'timestamp', nullable: true })
  sentAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
