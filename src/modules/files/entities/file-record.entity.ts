import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { ClientFileType } from '@modules/client-file-types/entities/client-file-type.entity';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { FileRelatedEntityType } from '../file-related-entity.enum';

@Entity({ name: 'files' })
export class FileRecord {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid', { name: 'org_id' })
  orgId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization!: Organization;

  /** S3 object key, or path relative to `uploads/` when STORAGE_DRIVER=disk. */
  @Column({ type: 'varchar', length: 1024, name: 'storage_path' })
  storagePath!: string;

  @Column({ type: 'varchar', length: 512, name: 'original_filename' })
  originalFilename!: string;

  @Column({ type: 'int', name: 'byte_size' })
  byteSize!: number;

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'mime_type' })
  mimeType!: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
    name: 'document_type',
  })
  documentType!: string | null;

  @Column('uuid', { name: 'client_file_type_id', nullable: true })
  clientFileTypeId!: string | null;

  @ManyToOne(() => ClientFileType, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'client_file_type_id' })
  clientFileType!: ClientFileType | null;

  @Column({ type: 'date', name: 'expires_at', nullable: true })
  expiresAt!: string | null;

  @Column({ type: 'date', name: 'effective_date' })
  effectiveDate!: string;

  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'version_label',
  })
  versionLabel!: string | null;

  /** Normalized tags (limits enforced in service). */
  @Column('text', { array: true, name: 'tags' })
  tags!: string[];

  /** Stable id grouping all versions of the same logical document. */
  @Column('uuid', { name: 'document_id' })
  documentId!: string;

  @Column({ type: 'int', name: 'version_number' })
  versionNumber!: number;

  @Column({ type: 'boolean', name: 'is_current' })
  isCurrent!: boolean;

  @Column('uuid', { name: 'uploaded_by_user_id', nullable: true })
  uploadedByUserId!: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'uploaded_by_user_id' })
  uploadedByUser!: User | null;

  @Column({ type: 'varchar', length: 50, name: 'related_entity_type' })
  relatedEntityType!: FileRelatedEntityType;

  @Column('uuid', { name: 'related_entity_id' })
  relatedEntityId!: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt!: Date | null;

  /** User who removed the row (soft delete). Upload/creator is `uploaded_by_user_id`. */
  @Column({ type: 'uuid', name: 'deleted_by', nullable: true })
  deletedBy!: string | null;
}
