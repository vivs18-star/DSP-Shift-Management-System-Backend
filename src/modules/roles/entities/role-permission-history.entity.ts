import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
} from 'typeorm';
import { Role } from './role.entity';
import { User } from '@modules/user/entities/user.entity';

@Entity({ name: 'role_permission_history' })
export class RolePermissionHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'role_id' })
  roleId: string;

  @Column({ type: 'varchar', length: 50 })
  module: string;

  @Column({ name: 'permission_type', type: 'varchar', length: 50 })
  permissionType: string; // 'canView' | 'canCreate' | 'canEdit' | 'canDelete'

  @Column({ name: 'before_value', type: 'boolean' })
  beforeValue: boolean;

  @Column({ name: 'after_value', type: 'boolean' })
  afterValue: boolean;

  @Column('uuid', { name: 'changed_by', nullable: true })
  changedById: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  // ---------- Relations ----------
  @ManyToOne(() => Role, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'role_id' })
  role: Role;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'changed_by' })
  changedBy: User;
}
