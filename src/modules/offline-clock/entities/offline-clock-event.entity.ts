import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum OfflineClockAction {
  CLOCK_IN = 'CLOCK_IN',
  CLOCK_OUT = 'CLOCK_OUT',
}

/**
 * Offline clock actions never count as official time on their own. They stay
 * OFFLINE_PENDING_REVIEW until the EVV / payer / operational compliance
 * workflow validates or rejects them.
 */
export enum OfflineClockEventStatus {
  PENDING_REVIEW = 'OFFLINE_PENDING_REVIEW',
  VALIDATED = 'VALIDATED',
  REJECTED = 'REJECTED',
}

export enum OfflineLocationSource {
  GPS = 'GPS',
  NETWORK = 'NETWORK',
  LAST_KNOWN = 'LAST_KNOWN',
}

/** Compliance hints computed at sync time and shown to reviewers. */
export enum OfflineClockReviewFlag {
  LOCATION_UNAVAILABLE = 'LOCATION_UNAVAILABLE',
  DEVICE_TIME_IN_FUTURE = 'DEVICE_TIME_IN_FUTURE',
  NO_LINKED_SHIFT = 'NO_LINKED_SHIFT',
  SHIFT_CANCELLED = 'SHIFT_CANCELLED',
  SHIFT_ALREADY_CLOCKED_IN = 'SHIFT_ALREADY_CLOCKED_IN',
  SHIFT_ALREADY_CLOCKED_OUT = 'SHIFT_ALREADY_CLOCKED_OUT',
  DUPLICATE_ACTION = 'DUPLICATE_ACTION',
  CLOCK_OUT_WITHOUT_CLOCK_IN = 'CLOCK_OUT_WITHOUT_CLOCK_IN',
  CLOCK_OUT_BEFORE_CLOCK_IN = 'CLOCK_OUT_BEFORE_CLOCK_IN',
}

/** Unique per DSP so a retried upload of the same queued action is a no-op. */
export const OFFLINE_CLOCK_EVENT_UNIQUE_INDEX =
  'UQ_offline_clock_events_dsp_client_event';

/** One clock-in or clock-out captured on a device without a connection. */
@Entity({ name: 'offline_clock_events' })
export class OfflineClockEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'dsp_id' })
  dspId: string;

  @Column('uuid', { name: 'client_id' })
  clientId: string;

  @Column('uuid', { name: 'visit_id', nullable: true })
  visitId: string | null;

  /** Device-generated idempotency key for the queued action. */
  @Column('uuid', { name: 'client_event_id' })
  clientEventId: string;

  @Column({ type: 'varchar', length: 20, name: 'action' })
  action: OfflineClockAction;

  /** Time on the device when the DSP tapped clock in / clock out. */
  @Column({ type: 'timestamptz', name: 'device_captured_at' })
  deviceCapturedAt: Date;

  @Column({
    type: 'varchar',
    length: 64,
    name: 'device_timezone',
    nullable: true,
  })
  deviceTimezone: string | null;

  @Column({ type: 'boolean', name: 'location_available', default: false })
  locationAvailable: boolean;

  @Column({
    type: 'decimal',
    name: 'latitude',
    precision: 10,
    scale: 8,
    nullable: true,
  })
  latitude: number | null;

  @Column({
    type: 'decimal',
    name: 'longitude',
    precision: 11,
    scale: 8,
    nullable: true,
  })
  longitude: number | null;

  @Column({ type: 'numeric', name: 'location_accuracy_meters', nullable: true })
  locationAccuracyMeters: number | null;

  @Column({
    type: 'timestamptz',
    name: 'location_captured_at',
    nullable: true,
  })
  locationCapturedAt: Date | null;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'location_source',
    nullable: true,
  })
  locationSource: OfflineLocationSource | null;

  /** Why the device had no fix (e.g. permission denied, timeout). */
  @Column({
    type: 'varchar',
    length: 100,
    name: 'location_unavailable_reason',
    nullable: true,
  })
  locationUnavailableReason: string | null;

  @Column({
    type: 'varchar',
    length: 30,
    name: 'status',
    default: OfflineClockEventStatus.PENDING_REVIEW,
  })
  status: OfflineClockEventStatus;

  /** Always false until the compliance workflow validates the entry. */
  @Column({ type: 'boolean', name: 'is_official', default: false })
  isOfficial: boolean;

  @Column({ type: 'jsonb', name: 'review_flags', default: () => "'[]'" })
  reviewFlags: OfflineClockReviewFlag[];

  @Column({ type: 'uuid', name: 'reviewed_by', nullable: true })
  reviewedBy: string | null;

  @Column({ type: 'timestamptz', name: 'reviewed_at', nullable: true })
  reviewedAt: Date | null;

  @Column({ type: 'text', name: 'review_note', nullable: true })
  reviewNote: string | null;

  /** Server receipt time (sync time), distinct from device capture time. */
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
