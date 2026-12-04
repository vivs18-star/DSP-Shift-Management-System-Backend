import { Organization } from '@modules/organization/entities/organization.entity';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { eXPRESDestinationMapping } from './eXPRES-destination-mapping.entity';

@Entity({ name: 'eXPRES_templates' })
export class eXPRESTemplate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ name: 'file_name', type: 'varchar', length: 512, nullable: true })
  fileName: string | null;

  @Column({
    name: 'file_path',
    type: 'varchar',
    length: 1024,
    nullable: true,
  })
  filePath: string | null;

  @Column({ name: 'mime_type', type: 'varchar', length: 255, nullable: true })
  mimeType: string | null;

  @Column({ name: 'file_size', type: 'int', nullable: true })
  fileSize: number | null;

  @Column({ name: 'display_on_billing', type: 'boolean', default: false })
  displayOnBilling: boolean;

  @Column({ name: 'column_layout', type: 'jsonb', nullable: true })
  columnLayout: Array<Record<string, unknown>> | null;

  @OneToMany(() => eXPRESDestinationMapping, (mapping) => mapping.template, {
    cascade: true,
  })
  destinationMappings: eXPRESDestinationMapping[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt: Date | null;
}
