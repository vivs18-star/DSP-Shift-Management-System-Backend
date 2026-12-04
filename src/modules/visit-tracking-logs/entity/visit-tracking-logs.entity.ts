import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Visit } from '@modules/visit/entities/visit.entity';

@Entity({ name: 'visit_tracking_logs' })
export class VisitTrackingLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'visit_id', type: 'uuid', nullable: false })
  shiftId: string;

  @ManyToOne(() => Visit, (visit) => visit.shiftLogHistory)
  @JoinColumn({ name: 'visit_id' })
  visit: Visit;

  @Column({ name: 'latitude', type: 'varchar', nullable: true })
  latitude: string;

  @Column({ name: 'longitude', type: 'varchar', nullable: true })
  longitude: string;

  @Column({ name: 'ip_address', type: 'varchar', nullable: true })
  ipAddress: string;

  @Column({ name: 'status', type: 'varchar', nullable: false })
  status: string;

  @Column({ name: 'timestamp', type: 'timestamp', nullable: false })
  timestamp: Date;

  /** Device-generated id of an offline-queued break event; unique per visit. */
  @Column({ name: 'client_request_id', type: 'uuid', nullable: true })
  clientRequestId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;
}
