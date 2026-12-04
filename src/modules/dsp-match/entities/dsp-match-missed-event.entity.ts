import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

@Entity({ name: 'dsp_match_missed_events' })
@Unique('uq_dsp_match_missed_dsp_search_day', [
  'dspUserId',
  'searchKey',
  'occurredOn',
])
export class DspMatchMissedEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'dsp_user_id' })
  dspUserId: string;

  /** SHA-256 of org + mode + rounded coords + state + county. Never store the address. */
  @Column({ name: 'search_key', type: 'varchar', length: 64 })
  searchKey: string;

  @Column({ name: 'occurred_on', type: 'date' })
  occurredOn: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
