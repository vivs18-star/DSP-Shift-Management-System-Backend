import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  DEVELOPER_APPLICATION_PRODUCT,
  DeveloperApplicationStatus,
} from '../developer-applications.constants';
import { DeveloperApplicationCredential } from './developer-application-credential.entity';

@Entity({ name: 'developer_applications' })
@Index('IDX_developer_applications_org_status', ['orgId', 'status'])
export class DeveloperApplication {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('varchar', { length: 120 })
  name: string;

  @Column('varchar', { length: 500, nullable: true })
  description: string | null;

  @Column('varchar', { length: 32, default: DEVELOPER_APPLICATION_PRODUCT })
  product: string;

  @Column('varchar', {
    length: 16,
    default: DeveloperApplicationStatus.ACTIVE,
  })
  status: DeveloperApplicationStatus;

  @Column('uuid', { name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column('uuid', { name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToMany(
    () => DeveloperApplicationCredential,
    (credential) => credential.application,
  )
  credentials: DeveloperApplicationCredential[];
}
