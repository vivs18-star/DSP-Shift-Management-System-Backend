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
import type { CareWeekday } from '../care-availability.constants';
import { DspCareProfile } from './dsp-care-profile.entity';

/**
 * Partial unique indexes (profile + config where weekday is null, and
 * profile + config + weekday where weekday is not null) are created in the
 * migration, not declared here.
 */
@Entity({ name: 'dsp_care_selections' })
export class DspCareSelection {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'profile_id' })
  profileId: string;

  @ManyToOne(() => DspCareProfile, (profile) => profile.selections, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'profile_id' })
  profile: DspCareProfile;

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
