import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Announcement } from './announcement.entity';
import { User } from '@modules/user/entities/user.entity';

/** Preselected emoji set — no free-text reactions are allowed. */
export enum AnnouncementReactionEmoji {
  THUMBS_UP = 'THUMBS_UP',
  HEART = 'HEART',
  CLAP = 'CLAP',
  LAUGH = 'LAUGH',
  SAD = 'SAD',
  SURPRISED = 'SURPRISED',
}

export const ANNOUNCEMENT_REACTION_EMOJI_DISPLAY: Record<
  AnnouncementReactionEmoji,
  string
> = {
  [AnnouncementReactionEmoji.THUMBS_UP]: '👍',
  [AnnouncementReactionEmoji.HEART]: '❤️',
  [AnnouncementReactionEmoji.CLAP]: '👏',
  [AnnouncementReactionEmoji.LAUGH]: '😂',
  [AnnouncementReactionEmoji.SAD]: '😢',
  [AnnouncementReactionEmoji.SURPRISED]: '😮',
};

/** One reaction row per (announcement, user) — reacting again overwrites the emoji. */
@Entity('announcement_reactions')
export class AnnouncementReaction {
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

  @Column({ type: 'varchar', length: 20 })
  emoji: AnnouncementReactionEmoji;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
