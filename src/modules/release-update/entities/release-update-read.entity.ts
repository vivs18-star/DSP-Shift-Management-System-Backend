import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '@modules/user/entities/user.entity';
import { ReleaseUpdate } from './release-update.entity';

/** Read receipt — one row per (release_update, user). */
@Entity('release_update_reads')
export class ReleaseUpdateRead {
  @PrimaryColumn('uuid', { name: 'release_update_id' })
  releaseUpdateId: string;

  @ManyToOne(() => ReleaseUpdate, (update) => update.reads, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'release_update_id' })
  releaseUpdate: ReleaseUpdate;

  @PrimaryColumn('uuid', { name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ name: 'opened_at', type: 'timestamptz' })
  openedAt: Date;

  /** Set when the user opens the associated walkthrough video. */
  @Column({ name: 'watched_at', type: 'timestamptz', nullable: true })
  watchedAt: Date | null;
}
