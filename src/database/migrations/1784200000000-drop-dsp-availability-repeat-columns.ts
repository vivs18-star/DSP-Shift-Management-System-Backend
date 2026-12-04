import { MigrationInterface, QueryRunner } from 'typeorm';

export class DropDspAvailabilityRepeatColumns1784200000000 implements MigrationInterface {
  name = 'DropDspAvailabilityRepeatColumns1784200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      DROP COLUMN IF EXISTS "repeat_days"
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      DROP COLUMN IF EXISTS "repeat_type"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ADD COLUMN IF NOT EXISTS "repeat_type" varchar(20) NOT NULL DEFAULT 'TIMEFRAME'
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ADD COLUMN IF NOT EXISTS "repeat_days" int
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ALTER COLUMN "repeat_type" DROP DEFAULT
    `);
  }
}
