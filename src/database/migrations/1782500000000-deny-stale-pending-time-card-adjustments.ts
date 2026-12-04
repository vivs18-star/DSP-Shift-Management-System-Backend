import { MigrationInterface, QueryRunner } from 'typeorm';

export class DenyStalePendingTimeCardAdjustments1782500000000 implements MigrationInterface {
  name = 'DenyStalePendingTimeCardAdjustments1782500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "time_card_adjustment_requests"
      SET
        "status" = 'DENIED',
        "denial_reason" = 'Cleared by administrator (one-time cleanup)',
        "resolved_at" = NOW()
      WHERE "status" = 'PENDING'
    `);
  }

  public async down(): Promise<void> {
    // Data cleanup is not reversible.
  }
}
