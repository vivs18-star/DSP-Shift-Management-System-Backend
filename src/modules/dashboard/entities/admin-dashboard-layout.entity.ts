import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

export enum AdminDashboardLayoutScope {
  ORG_ROLE_DEFAULT = 'ORG_ROLE_DEFAULT',
  USER_OVERRIDE = 'USER_OVERRIDE',
}

export type AdminDashboardWidgetPlacement = {
  key: string;
  order: number;
  /** Full row (default) or half width on md+ screens for side-by-side pairs. */
  span?: 'full' | 'half';
};

@Entity({ name: 'admin_dashboard_layouts' })
@Unique(['orgId', 'scope', 'scopeKey'])
export class AdminDashboardLayout {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({ type: 'varchar', length: 32 })
  scope: AdminDashboardLayoutScope;

  @Column({ type: 'varchar', length: 100, name: 'scope_key' })
  scopeKey: string;

  @Column({ type: 'jsonb' })
  widgets: AdminDashboardWidgetPlacement[];

  @Column({
    type: 'jsonb',
    name: 'disabled_quick_action_paths',
    nullable: true,
  })
  disabledQuickActionPaths: string[] | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
