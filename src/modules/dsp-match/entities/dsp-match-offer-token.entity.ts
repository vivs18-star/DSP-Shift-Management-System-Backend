import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

export type DspMatchOfferDecision = 'yes' | 'no';

@Entity({ name: 'dsp_match_offer_tokens' })
@Unique('uq_dsp_match_offer_token_hash', ['tokenHash'])
@Unique('uq_dsp_match_offer_dsp_period', ['dspUserId', 'periodOn'])
export class DspMatchOfferToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'dsp_user_id' })
  dspUserId: string;

  @Column({ name: 'token_hash', type: 'varchar', length: 64 })
  tokenHash: string;

  @Column({ name: 'match_count', type: 'int' })
  matchCount: number;

  @Column({ name: 'period_on', type: 'date' })
  periodOn: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @Column({ name: 'decision', type: 'varchar', length: 8, nullable: true })
  decision: DspMatchOfferDecision | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
