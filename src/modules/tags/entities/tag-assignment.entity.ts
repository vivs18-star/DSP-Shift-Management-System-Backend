import { Tag } from './tag.entity';
import { TagSubjectType } from './tag-subject-type.enum';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ name: 'tag_assignments' })
@Index('IDX_tag_assignments_expires_at', ['expiresAt'])
@Index('IDX_tag_assignments_subject', ['subjectType', 'subjectId'])
export class TagAssignment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'tag_id' })
  tagId: string;

  @ManyToOne(() => Tag, (tag) => tag.assignments, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tag_id' })
  tag: Tag;

  @Column({ type: 'varchar', length: 32, name: 'subject_type' })
  subjectType: TagSubjectType;

  @Column('uuid', { name: 'subject_id' })
  subjectId: string;

  @CreateDateColumn({ name: 'attached_at' })
  attachedAt: Date;

  @Column({ type: 'timestamp', name: 'expires_at', nullable: true })
  expiresAt: Date | null;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;
}
