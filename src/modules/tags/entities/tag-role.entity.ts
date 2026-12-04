import { Role } from '@modules/roles/entities/role.entity';
import { Tag } from './tag.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** Defines which roles can see/use a tag in create/edit pickers (System Settings). */
@Entity({ name: 'tag_roles' })
@Index('UQ_tag_roles_org_tag_role', ['orgId', 'tagId', 'roleId'], {
  unique: true,
})
export class TagRole {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'tag_id' })
  tagId: string;

  @ManyToOne(() => Tag, (tag) => tag.tagRoles, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tag_id' })
  tag: Tag;

  @Column('uuid', { name: 'role_id' })
  roleId: string;

  @ManyToOne(() => Role, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'role_id' })
  role: Role;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
