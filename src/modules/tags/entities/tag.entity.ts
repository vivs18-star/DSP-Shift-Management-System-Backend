import { Organization } from '@modules/organization/entities/organization.entity';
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
import { TagAssignment } from './tag-assignment.entity';
import { TagRole } from './tag-role.entity';

@Entity({ name: 'tags' })
export class Tag {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ type: 'varchar', length: 100 })
  label: string;

  /** When set, assignments get `expires_at = attached_at + N days`. Null = permanent. */
  @Column({ type: 'int', name: 'expiration_days', nullable: true })
  expirationDays: number | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;

  @OneToMany(() => TagAssignment, (a) => a.tag)
  assignments: TagAssignment[];

  /** Roles allowed to use this tag in pickers (System Settings). */
  @OneToMany(() => TagRole, (tr) => tr.tag)
  tagRoles: TagRole[];
}
