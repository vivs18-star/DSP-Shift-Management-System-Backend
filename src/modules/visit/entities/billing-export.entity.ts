import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { BillingExportItem } from './billing-export-item.entity';

@Entity({ name: 'billing_exports' })
export class BillingExport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'exported_by' })
  exportedByUser?: User | null;

  @Column('uuid', { name: 'exported_by', nullable: true })
  exportedBy?: string | null;

  @Column({ type: 'timestamp', name: 'exported_at' })
  exportedAt: Date;

  @Column({ type: 'jsonb', name: 'filters_json', nullable: true })
  filtersJson?: Record<string, unknown> | null;

  @Column({ type: 'int', name: 'row_count', default: 0 })
  rowCount: number;

  @OneToMany(() => BillingExportItem, (item) => item.billingExport)
  items: BillingExportItem[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
