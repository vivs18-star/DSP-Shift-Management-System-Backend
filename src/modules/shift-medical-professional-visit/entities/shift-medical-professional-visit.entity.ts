import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';

export enum MedicalProfessionalType {
  MEDICAL_PROFESSIONAL = 'MEDICAL_PROFESSIONAL',
  CONSULTANT = 'CONSULTANT',
  THERAPIST = 'THERAPIST',
  OTHER = 'OTHER',
}

@Entity({ name: 'shift_medical_professional_visits' })
export class ShiftMedicalProfessionalVisit {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column({ type: 'varchar', length: 32, name: 'professional_type' })
  professionalType: MedicalProfessionalType;

  @Column({
    type: 'varchar',
    length: 120,
    name: 'other_professional_type',
    nullable: true,
  })
  otherProfessionalType: string | null;

  @Column({ type: 'timestamptz', name: 'visited_at' })
  visitedAt: Date;

  @Column({ type: 'text' })
  reason: string;

  @Column('uuid', { name: 'created_by_user_id' })
  createdByUserId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser: User;

  @Column({ type: 'timestamptz', name: 'client_updated_at' })
  clientUpdatedAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt: Date | null;
}
