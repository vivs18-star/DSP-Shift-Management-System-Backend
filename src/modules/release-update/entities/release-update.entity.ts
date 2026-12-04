import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ReleaseUpdateRead } from './release-update-read.entity';
import { Release } from './release.entity';

export enum ReleaseUpdateCategory {
  NEW_FEATURE = 'New Feature',
  ENHANCEMENT = 'Enhancement',
  BUG_FIX = 'Bug Fix',
  IMPORTANT_UPDATE = 'Important Update',
}

@Entity('release_updates')
@Index('UQ_release_updates_release_feature_key', ['releaseId', 'featureKey'], {
  unique: true,
})
export class ReleaseUpdate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'release_id', type: 'uuid' })
  releaseId: string;

  @ManyToOne(() => Release, (release) => release.updates, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'release_id' })
  release: Release;

  @Column({ name: 'feature_key', type: 'varchar', length: 200 })
  featureKey: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text' })
  summary: string;

  @Column({ type: 'varchar', length: 40 })
  category: ReleaseUpdateCategory | string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  module: string | null;

  @Column({ name: 'video_url', type: 'text', nullable: true })
  videoUrl: string | null;

  @Column({ name: 'video_storage_key', type: 'text', nullable: true })
  videoStorageKey: string | null;

  @Column({
    name: 'video_original_name',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  videoOriginalName: string | null;

  @Column({
    name: 'video_mime_type',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  videoMimeType: string | null;

  @Column({ name: 'video_byte_size', type: 'bigint', nullable: true })
  videoByteSize: string | null;

  @Column({ name: 'docs_url', type: 'text', nullable: true })
  docsUrl: string | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToMany(() => ReleaseUpdateRead, (read) => read.releaseUpdate)
  reads: ReleaseUpdateRead[];
}
