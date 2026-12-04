import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum TrainingContentType {
  VIDEO = 'VIDEO',
  SELF_GUIDED = 'SELF_GUIDED',
  SOP_GUIDE = 'SOP_GUIDE',
  QUICK_RESOURCE = 'QUICK_RESOURCE',
}

export enum TrainingContentCategory {
  PLATFORM_BASICS = 'PLATFORM_BASICS',
  SCHEDULING = 'SCHEDULING',
  CLINICAL_NOTES = 'CLINICAL_NOTES',
  TELEHEALTH_SESSIONS = 'TELEHEALTH_SESSIONS',
  INTAKE = 'INTAKE',
  INSURANCE_BILLING = 'INSURANCE_BILLING',
  COMPLIANCE = 'COMPLIANCE',
  SUPPORT = 'SUPPORT',
}

export enum TrainingContentStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  ARCHIVED = 'ARCHIVED',
}

@Entity({ name: 'training_contents' })
export class TrainingContent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId!: string;

  @ManyToOne(() => Organization, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization!: Organization;

  @Column({ name: 'content_type', type: 'varchar', length: 30 })
  contentType!: TrainingContentType;

  @Column({ type: 'varchar', length: 40 })
  category!: TrainingContentCategory;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ name: 'short_description', type: 'text' })
  shortDescription!: string;

  @Column({ name: 'audience_roles', type: 'text', array: true, default: '{}' })
  audienceRoles!: string[];

  @Column({ name: 'owner_name', type: 'varchar', length: 200 })
  ownerName!: string;

  @Column({ type: 'text', array: true, default: '{}' })
  keywords!: string[];

  @Column({ type: 'varchar', length: 20, default: TrainingContentStatus.DRAFT })
  status!: TrainingContentStatus;

  @Column({ name: 'duration_seconds', type: 'int', nullable: true })
  durationSeconds!: number | null;

  @Column({ name: 'launch_path', type: 'varchar', length: 500, nullable: true })
  launchPath!: string | null;

  @Column({ name: 'asset_file_id', type: 'uuid', nullable: true })
  assetFileId!: string | null;

  @Column({ name: 'caption_file_id', type: 'uuid', nullable: true })
  captionFileId!: string | null;

  @Column({
    name: 'external_url',
    type: 'varchar',
    length: 2000,
    nullable: true,
  })
  externalUrl!: string | null;

  @Column({ name: 'allow_download', type: 'boolean', default: true })
  allowDownload!: boolean;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;

  @Column({
    name: 'content_updated_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  contentUpdatedAt!: Date;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy!: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  creator!: User | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy!: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'updated_by' })
  updater!: User | null;

  @Column({ name: 'published_by', type: 'uuid', nullable: true })
  publishedBy!: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'published_by' })
  publisher!: User | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
