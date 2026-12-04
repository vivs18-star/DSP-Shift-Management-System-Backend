import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Announcement } from './announcement.entity';

export enum AnnouncementTargetType {
  USER = 'USER',
  ROLE = 'ROLE',
  GROUP = 'GROUP',
}

@Entity('announcement_targets')
export class AnnouncementTarget {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'announcement_id', type: 'uuid' })
  announcementId: string;

  @ManyToOne(() => Announcement, (announcement) => announcement.targets, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'announcement_id' })
  announcement: Announcement;

  @Column({ name: 'target_type', type: 'varchar', length: 10 })
  targetType: AnnouncementTargetType;

  /** User id, role id, or group id depending on `targetType`. */
  @Column({ name: 'target_id', type: 'uuid' })
  targetId: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
