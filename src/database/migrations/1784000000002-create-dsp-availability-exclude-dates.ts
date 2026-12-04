import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDspAvailabilityExcludeDates1784000000002 implements MigrationInterface {
  name = 'CreateDspAvailabilityExcludeDates1784000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "dsp_availability_exclude_dates" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "availability_id" uuid NOT NULL,
        "exclude_date" date NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_dsp_availability_exclude_dates" PRIMARY KEY ("id"),
        CONSTRAINT "FK_dsp_availability_exclude_dates_availability"
          FOREIGN KEY ("availability_id")
          REFERENCES "dsp_availability"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_dsp_availability_exclude_dates"
          UNIQUE ("availability_id", "exclude_date")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_dsp_availability_exclude_dates_availability"
      ON "dsp_availability_exclude_dates" ("availability_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "dsp_availability_exclude_dates"`,
    );
  }
}
