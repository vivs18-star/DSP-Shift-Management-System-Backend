import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ActionItem } from '@modules/action-item/entities/action-item.entity';

@Entity({ name: 'shift_incidents' })
export class ShiftIncident {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @ManyToOne(() => Visit, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column('uuid', { name: 'client_id', nullable: true })
  clientId: string | null;

  @ManyToOne(() => Patient, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'client_id' })
  client: Patient | null;

  @Column('uuid', { name: 'dsp_id', nullable: true })
  dspId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'dsp_id' })
  dsp: User | null;

  @Column({ type: 'timestamp', name: 'occurred_at' })
  occurredAt: Date;

  @Column({ type: 'varchar', nullable: true })
  location: string | null;

  @Column({ type: 'text' })
  details: string;

  @Column('uuid', { name: 'action_item_id', nullable: true })
  actionItemId: string | null;

  @ManyToOne(() => ActionItem, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'action_item_id' })
  actionItem: ActionItem | null;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdBy: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  createdByUser: User | null;

  /**
   * Device-generated id for a report captured offline. Unique per reporting
   * user, so a re-sent queued report returns the original row.
   */
  @Column('uuid', { name: 'client_request_id', nullable: true })
  clientRequestId: string | null;

  /** When the device captured the report (may be well before it synced). */
  @Column({ type: 'timestamp', name: 'client_captured_at', nullable: true })
  clientCapturedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
