import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ReportFolder } from './report-folder.entity';
import { SavedReportShare } from './saved-report-share.entity';
import type { ReportDefinition } from '../report-definition';

@Entity({ name: 'saved_reports' })
@Index(['orgId', 'folderId'])
@Index(['orgId', 'showOnDashboard'])
export class SavedReport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'folder_id' })
  folderId: string;

  @ManyToOne(() => ReportFolder, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'folder_id' })
  folder: ReportFolder;

  @Column('varchar', { length: 150 })
  name: string;

  @Column({ type: 'jsonb', default: () => `'{}'` })
  definition: ReportDefinition;

  @Column('boolean', { name: 'show_on_dashboard', default: false })
  showOnDashboard: boolean;

  @Column('text', {
    array: true,
    name: 'dashboard_column_keys',
    default: () => "'{}'",
  })
  dashboardColumnKeys: string[];

  @Column('uuid', { name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column('uuid', { name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToMany(() => SavedReportShare, (share) => share.report)
  shares: SavedReportShare[];
}
