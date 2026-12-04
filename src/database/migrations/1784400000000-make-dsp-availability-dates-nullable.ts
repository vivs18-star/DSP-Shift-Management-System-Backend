import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakeDspAvailabilityDatesNullable1784400000000 implements MigrationInterface {
  name = 'MakeDspAvailabilityDatesNullable1784400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ADD COLUMN IF NOT EXISTS "start_date" date
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ADD COLUMN IF NOT EXISTS "end_date" date
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ALTER COLUMN "start_date" DROP NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ALTER COLUMN "end_date" DROP NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "dsp_availability"
      SET "start_date" = CURRENT_DATE
      WHERE "start_date" IS NULL
    `);
    await queryRunner.query(`
      UPDATE "dsp_availability"
      SET "end_date" = (CURRENT_DATE + INTERVAL '1 year')::date
      WHERE "end_date" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ALTER COLUMN "start_date" SET NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ALTER COLUMN "end_date" SET NOT NULL
    `);
  }
}
