import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddClockoutTimeChangeFields1786500000003 implements MigrationInterface {
  name = 'AddClockoutTimeChangeFields1786500000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "ended_at_edited_at" TIMESTAMP NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "time_card_adjustment_requests"
      ADD COLUMN IF NOT EXISTS "request_source" character varying(16) NOT NULL DEFAULT 'MANUAL'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "time_card_adjustment_requests"
      DROP COLUMN IF EXISTS "request_source"
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "ended_at_edited_at"
    `);
  }
}
