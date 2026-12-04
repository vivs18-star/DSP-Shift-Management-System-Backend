import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { SavedReport } from './saved-report.entity';

export enum SavedReportShareTargetType {
  USER = 'USER',
  ROLE = 'ROLE',
}

@Entity({ name: 'saved_report_shares' })
@Unique(['reportId', 'targetType', 'targetId'])
@Index(['targetType', 'targetId'])
export class SavedReportShare {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'report_id' })
  reportId: string;

  @ManyToOne(() => SavedReport, (report) => report.shares, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'report_id' })
  report: SavedReport;

  @Column({ type: 'varchar', length: 16, name: 'target_type' })
  targetType: SavedReportShareTargetType;

  @Column('uuid', { name: 'target_id' })
  targetId: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
