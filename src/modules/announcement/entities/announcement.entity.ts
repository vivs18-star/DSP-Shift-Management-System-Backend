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
import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { AnnouncementTarget } from './announcement-target.entity';

export enum AnnouncementPriority {
  NORMAL = 'NORMAL',
  MEDIUM = 'MEDIUM',
  IMPORTANT = 'IMPORTANT',
}

@Entity('announcements')
export class Announcement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @ManyToOne(() => Organization, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text' })
  body: string;

  @Column({
    type: 'varchar',
    length: 20,
    default: AnnouncementPriority.NORMAL,
  })
  priority: AnnouncementPriority;

  /** Org-wide broadcast flag. When true, explicit `targets` rows are ignored. */
  @Column({ name: 'target_all_users', type: 'boolean', default: false })
  targetAllUsers: boolean;

  /** Optional hero/carousel image stored via files module (SYSTEM binding). */
  @Column({ name: 'image_file_id', type: 'uuid', nullable: true })
  imageFileId: string | null;

  /** When set, DSP feed hides the announcement after this timestamp. */
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  /** When true, targeted end-users must explicitly acknowledge before dismissing. */
  @Column({ name: 'require_acknowledgement', type: 'boolean', default: false })
  requireAcknowledgement: boolean;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  creator: User | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;

  @OneToMany(() => AnnouncementTarget, (target) => target.announcement, {
    cascade: true,
  })
  targets: AnnouncementTarget[];
}
