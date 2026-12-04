import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { eXPRESTemplate } from './eXPRES-template.entity';

@Entity({ name: 'eXPRES_destination_mappings' })
@Unique('UQ_eXPRES_mapping_template_destination', [
  'templateId',
  'destinationField',
])
export class eXPRESDestinationMapping {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @Column({ name: 'template_id', type: 'uuid' })
  templateId: string;

  @ManyToOne(() => eXPRESTemplate, (template) => template.destinationMappings, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'template_id' })
  template: eXPRESTemplate;

  @Column({ name: 'destination_field', type: 'varchar', length: 255 })
  destinationField: string;

  @Column({ name: 'external_value', type: 'varchar', length: 2 })
  externalValue: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
