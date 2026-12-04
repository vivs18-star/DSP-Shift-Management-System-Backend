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
import { Announcement } from '@modules/announcement/entities/announcement.entity';
import { EventTarget } from './event-target.entity';

@Entity('calendar_events')
export class CalendarEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @ManyToOne(() => Organization, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'starts_at', type: 'timestamptz' })
  startsAt: Date;

  @Column({ name: 'ends_at', type: 'timestamptz' })
  endsAt: Date;

  @Column({ name: 'is_all_day', type: 'boolean', default: false })
  isAllDay: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true })
  location: string | null;

  /** Minutes before start for first reminder. Null = no reminder. */
  @Column({ name: 'reminder1_minutes', type: 'int', nullable: true })
  reminder1Minutes: number | null;

  /** Minutes before start for second reminder. Null = no reminder. */
  @Column({ name: 'reminder2_minutes', type: 'int', nullable: true })
  reminder2Minutes: number | null;

  /** Org-wide broadcast flag. When true, explicit `targets` rows are ignored. */
  @Column({ name: 'target_all_users', type: 'boolean', default: false })
  targetAllUsers: boolean;

  @Column({ name: 'announcement_id', type: 'uuid', nullable: true })
  announcementId: string | null;

  @ManyToOne(() => Announcement, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'announcement_id' })
  announcement: Announcement | null;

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

  @OneToMany(() => EventTarget, (target) => target.event, {
    cascade: true,
  })
  targets: EventTarget[];
}
