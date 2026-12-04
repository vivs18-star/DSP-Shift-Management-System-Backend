import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { DspAvailabilityDay } from './dsp-availability-day.entity';
import { DspAvailabilityExcludeDate } from './dsp-availability-exclude-date.entity';
import type { DspAvailabilityStatus } from '../dsp-availability.types';

@Entity({ name: 'dsp_availability' })
export class DspAvailability {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'dsp_id' })
  dspId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dsp_id' })
  dsp: User;

  @Column({ type: 'date', name: 'start_date', nullable: true })
  startDate: string | null;

  @Column({ type: 'date', name: 'end_date', nullable: true })
  endDate: string | null;

  @Column({ type: 'varchar', length: 20, default: 'ACTIVE' })
  status: DspAvailabilityStatus;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdBy: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by' })
  creator: User | null;

  @OneToMany(() => DspAvailabilityDay, (day) => day.availability, {
    cascade: true,
  })
  days: DspAvailabilityDay[];

  @OneToMany(
    () => DspAvailabilityExcludeDate,
    (excludeDate) => excludeDate.availability,
    { cascade: true },
  )
  excludeDates: DspAvailabilityExcludeDate[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
