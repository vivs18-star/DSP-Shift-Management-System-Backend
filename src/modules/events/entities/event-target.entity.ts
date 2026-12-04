import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CalendarEvent } from './event.entity';

export enum EventTargetType {
  USER = 'USER',
  ROLE = 'ROLE',
  GROUP = 'GROUP',
}

@Entity('calendar_event_targets')
export class EventTarget {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'event_id', type: 'uuid' })
  eventId: string;

  @ManyToOne(() => CalendarEvent, (event) => event.targets, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'event_id' })
  event: CalendarEvent;

  @Column({ name: 'target_type', type: 'varchar', length: 10 })
  targetType: EventTargetType;

  /** User id, role id, or group id depending on `targetType`. */
  @Column({ name: 'target_id', type: 'uuid' })
  targetId: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
