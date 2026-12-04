import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SystemConfig } from '@modules/system-config/entities/system-config.entity';
import type { CareWeekday } from '@modules/care-availability/care-availability.constants';
import { DspApplication } from './dsp-application.entity';

@Entity({ name: 'dsp_application_selections' })
export class DspApplicationSelection {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'application_id' })
  applicationId: string;

  @ManyToOne(() => DspApplication, (app) => app.selections, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'application_id' })
  application: DspApplication;

  @Column('uuid', { name: 'system_config_id' })
  systemConfigId: string;

  @ManyToOne(() => SystemConfig, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'system_config_id' })
  systemConfig: SystemConfig;

  @Column({ name: 'weekday', type: 'varchar', length: 10, nullable: true })
  weekday: CareWeekday | null;

  @Column({ name: 'explanation', type: 'text', nullable: true })
  explanation: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
