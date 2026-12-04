import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { Visit } from './visit.entity';
import { BillingExport } from './billing-export.entity';

@Entity({ name: 'billing_export_items' })
export class BillingExportItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => BillingExport, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'billing_export_id' })
  billingExport: BillingExport;

  @Column('uuid', { name: 'billing_export_id' })
  billingExportId: string;

  @ManyToOne(() => Visit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column('uuid', { name: 'visit_id' })
  visitId: string;

  @Column({ type: 'timestamp', name: 'exported_at' })
  exportedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
