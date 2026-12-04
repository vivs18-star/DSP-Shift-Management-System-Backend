import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { ClientCareChangeAcknowledgement } from './client-care-change-acknowledgement.entity';

export type ClientCareChangeFieldDiff = Record<
  string,
  { oldValue: unknown; newValue: unknown }
>;

export type CarePlanStructuredDiff = {
  added: Array<Record<string, unknown>>;
  removed: Array<Record<string, unknown>>;
  modified: Array<{
    id: string;
    label: string;
    changes: Record<string, { oldValue: unknown; newValue: unknown }>;
  }>;
};

@Entity({ name: 'client_care_change_events' })
export class ClientCareChangeEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'client_id' })
  clientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'client_id' })
  client: Patient;

  @Column('uuid', { name: 'created_by_user_id', nullable: true })
  createdByUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser: User | null;

  @Column({ name: 'change_fields', type: 'jsonb' })
  changeFields: ClientCareChangeFieldDiff;

  @Column({ name: 'care_plan_diff', type: 'jsonb', nullable: true })
  carePlanDiff: CarePlanStructuredDiff | null;

  @Column({
    name: 'care_plan_hash_before',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  carePlanHashBefore: string | null;

  @Column({
    name: 'care_plan_hash_after',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  carePlanHashAfter: string | null;

  @Column({ name: 'superseded_at', type: 'timestamptz', nullable: true })
  supersededAt: Date | null;

  @Column('uuid', { name: 'superseded_by_event_id', nullable: true })
  supersededByEventId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @OneToMany(() => ClientCareChangeAcknowledgement, (row) => row.event)
  acknowledgements: ClientCareChangeAcknowledgement[];
}
