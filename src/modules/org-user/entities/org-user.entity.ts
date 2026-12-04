import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { Entity, PrimaryColumn, ManyToOne, JoinColumn, Column } from 'typeorm';

@Entity({ name: 'org_users' })
export class OrgUser {
  @PrimaryColumn('uuid', { name: 'user_id' })
  userId: string;

  @PrimaryColumn('uuid', { name: 'org_id' })
  orgId: string;

  @Column({
    name: 'clock_out_reminder_distance_value',
    type: 'decimal',
    precision: 10,
    scale: 4,
    nullable: true,
  })
  clockOutReminderDistanceValue: number | null;

  @Column({
    name: 'clock_out_reminder_distance_unit',
    type: 'varchar',
    length: 8,
    nullable: true,
  })
  clockOutReminderDistanceUnit: string | null;

  @Column({
    name: 'clock_out_reminder_hours',
    type: 'decimal',
    precision: 6,
    scale: 2,
    nullable: true,
  })
  clockOutReminderHours: number | null;

  // ---------- Audit Tracking ----------
  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;

  // ----- RELATIONS -----
  @ManyToOne(() => User, (user) => user.userOrgs, { onDelete: 'CASCADE' }) // Update this to match the property name `userOrgs`
  @JoinColumn({ name: 'user_id' })
  user: User;

  @ManyToOne(() => Organization, (organization) => organization.orgUsers, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;
}
