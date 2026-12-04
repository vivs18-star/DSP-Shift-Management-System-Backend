import { User } from '@modules/user/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'user_notification_preferences' })
export class UserNotificationPreference {
  @PrimaryColumn('uuid', { name: 'user_id' })
  userId: string;

  @Column({ type: 'boolean', name: 'shift_reminders', default: true })
  shiftReminders: boolean;

  @Column({ type: 'boolean', default: true })
  messages: boolean;

  @Column({ type: 'boolean', name: 'action_center', default: true })
  actionCenter: boolean;

  @Column({ type: 'boolean', default: true })
  forms: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;
}
