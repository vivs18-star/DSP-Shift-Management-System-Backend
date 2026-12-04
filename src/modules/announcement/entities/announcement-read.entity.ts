import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Announcement } from './announcement.entity';
import { User } from '@modules/user/entities/user.entity';

/** Read receipt — one row per (announcement, user), first-open-wins on `openedAt`. */
@Entity('announcement_reads')
export class AnnouncementRead {
  @PrimaryColumn('uuid', { name: 'announcement_id' })
  announcementId: string;

  @ManyToOne(() => Announcement, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'announcement_id' })
  announcement: Announcement;

  @PrimaryColumn('uuid', { name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ name: 'opened_at', type: 'timestamptz' })
  openedAt: Date;

  /** Explicit OK click on captive acknowledgement popup (require-ack announcements). */
  @Column({ name: 'acknowledged_at', type: 'timestamptz', nullable: true })
  acknowledgedAt: Date | null;
}
