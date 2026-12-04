import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';

@Entity('form_folders')
@Index(['orgId', 'parentId'])
@Index(['orgId', 'isActive'])
export class FormFolder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('varchar', { length: 100 })
  name: string;

  @Column('uuid', { name: 'parent_id', nullable: true })
  parentId: string | null;

  @ManyToOne(() => FormFolder, (folder) => folder.children, {
    onDelete: 'RESTRICT',
    nullable: true,
  })
  @JoinColumn({ name: 'parent_id' })
  parent: FormFolder;

  @OneToMany(() => FormFolder, (folder) => folder.parent)
  children: FormFolder[];

  @Column('smallint', { default: 1 })
  depth: number;

  @Index({ spatial: false })
  @Column('uuid', {
    array: true,
    name: 'role_ids',
    default: () => "'{}'",
  })
  roleIds: string[];

  @Column('boolean', { name: 'is_system', default: false })
  isSystem: boolean;

  @Column('int', { name: 'sort_order', default: 0 })
  sortOrder: number;

  @Column('boolean', { name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdBy: string | null;
}
