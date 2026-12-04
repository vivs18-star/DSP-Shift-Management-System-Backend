import { User } from '@modules/user/entities/user.entity';
import { RoleCategory } from '@common/constants';
import { RolePermission } from './role-permission.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToMany,
  CreateDateColumn,
} from 'typeorm';

@Entity({ name: 'roles' })
export class Role {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50, unique: true })
  name: string;

  @Column({ type: 'varchar', length: 50, unique: true })
  slug: string;

  @Column({ name: 'is_system', type: 'boolean', default: false })
  isSystem: boolean;

  @Column({ type: 'varchar', length: 20, default: RoleCategory.EMPLOYEE })
  category: RoleCategory;

  // ---------- Timestamp ----------
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  // ---------- Relations ----------
  @OneToMany(() => User, (user) => user.role)
  users: User[];

  @OneToMany(() => RolePermission, (rp) => rp.role, { cascade: true })
  permissions: RolePermission[];
}
