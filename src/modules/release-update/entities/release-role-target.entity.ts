import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Role } from '@modules/roles/entities/role.entity';
import { Release } from './release.entity';

@Entity('release_role_targets')
@Index('UQ_release_role_targets_release_role', ['releaseId', 'roleId'], {
  unique: true,
})
export class ReleaseRoleTarget {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'release_id', type: 'uuid' })
  releaseId: string;

  @ManyToOne(() => Release, (release) => release.roleTargets, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'release_id' })
  release: Release;

  @Column({ name: 'role_id', type: 'uuid' })
  roleId: string;

  @ManyToOne(() => Role, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'role_id' })
  role: Role;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
