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
import { EmergencyPlan } from '@modules/emergency-plan/entities/emergency-plan.entity';
import { ActionItem } from '@modules/action-item/entities/action-item.entity';

@Entity({ name: 'shift_emergency_reports' })
export class ShiftEmergencyReport {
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

  @Column({ type: 'text', name: 'what_happened' })
  whatHappened: string;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'emergency_category',
    nullable: true,
  })
  emergencyCategory: string | null;

  @Column('uuid', { name: 'emergency_plan_id', nullable: true })
  emergencyPlanId: string | null;

  @ManyToOne(() => EmergencyPlan, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'emergency_plan_id' })
  emergencyPlan: EmergencyPlan | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'emergency_plan_name',
    nullable: true,
  })
  emergencyPlanName: string | null;

  @Column({ type: 'int', name: 'plan_template_version', nullable: true })
  planTemplateVersion: number | null;

  @Column('uuid', { name: 'action_item_id', nullable: true })
  actionItemId: string | null;

  @ManyToOne(() => ActionItem, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'action_item_id' })
  actionItem: ActionItem | null;

  @Column({ type: 'boolean', name: 'staff_notified', default: false })
  staffNotified: boolean;

  @Column({
    type: 'varchar',
    length: 32,
    name: 'notification_status',
    nullable: true,
  })
  notificationStatus: string | null;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdBy: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  createdByUser: User | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
