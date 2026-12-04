import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ClientCareChangeEvent } from './client-care-change-event.entity';

export enum ClientCareChangeAckStatus {
  PENDING = 'PENDING',
  ACKNOWLEDGED = 'ACKNOWLEDGED',
  CANCELLED = 'CANCELLED',
}

@Entity({ name: 'client_care_change_acknowledgements' })
export class ClientCareChangeAcknowledgement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'event_id' })
  eventId: string;

  @ManyToOne(() => ClientCareChangeEvent, (event) => event.acknowledgements, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'event_id' })
  event: ClientCareChangeEvent;

  @Column('uuid', { name: 'client_id' })
  clientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'client_id' })
  client: Patient;

  @Column('uuid', { name: 'dsp_id' })
  dspId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dsp_id' })
  dsp: User;

  @Column({ name: 'status', type: 'varchar', length: 20 })
  status: ClientCareChangeAckStatus;

  @Column({ name: 'acknowledged_at', type: 'timestamptz', nullable: true })
  acknowledgedAt: Date | null;

  @Column('uuid', { name: 'acknowledged_by_user_id', nullable: true })
  acknowledgedByUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'acknowledged_by_user_id' })
  acknowledgedByUser: User | null;

  @Column('uuid', { name: 'acknowledged_from_visit_id', nullable: true })
  acknowledgedFromVisitId: string | null;

  @ManyToOne(() => Visit, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'acknowledged_from_visit_id' })
  acknowledgedFromVisit: Visit | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
