import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'dsp_match_offer_snoozes' })
export class DspMatchOfferSnooze {
  @PrimaryColumn('uuid', { name: 'dsp_user_id' })
  dspUserId: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({ name: 'snooze_until', type: 'timestamptz' })
  snoozeUntil: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
