import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { NotificatinEvent, NotificationStatus } from '../types';

@Entity({ name: 'notifications' })
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: false })
  userId: string;

  /** Optional visit this notification is about — used to dedupe shift-running reminders. */
  @Column({ name: 'visit_id', type: 'uuid', nullable: true })
  visitId: string | null;

  @Column({ name: 'event_type', type: 'varchar', nullable: false })
  event: NotificatinEvent;

  @Column({ name: 'title', type: 'varchar', nullable: false })
  title: string;

  @Column({ name: 'message', type: 'varchar', nullable: false })
  message: string;

  @Column({
    name: 'status',
    type: 'varchar',
    default: NotificationStatus.UNREAD,
  })
  status: NotificationStatus;

  @Column({
    name: 'channel',
    type: 'varchar',
    default: 'IN_APP',
  })
  channel: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date;
}
