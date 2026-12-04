import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDspAvailabilityTables1784000000000 implements MigrationInterface {
  name = 'CreateDspAvailabilityTables1784000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "dsp_availability" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "dsp_id" uuid NOT NULL,
        "repeat_type" varchar(20) NOT NULL,
        "repeat_days" int,
        "start_date" date NOT NULL,
        "end_date" date NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'ACTIVE',
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_dsp_availability" PRIMARY KEY ("id"),
        CONSTRAINT "FK_dsp_availability_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_dsp_availability_dsp" FOREIGN KEY ("dsp_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_dsp_availability_created_by" FOREIGN KEY ("created_by")
          REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "UQ_dsp_availability_org_dsp" UNIQUE ("org_id", "dsp_id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "dsp_availability_days" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "availability_id" uuid NOT NULL,
        "day_of_week" smallint NOT NULL,
        "is_active" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_dsp_availability_days" PRIMARY KEY ("id"),
        CONSTRAINT "FK_dsp_availability_days_availability" FOREIGN KEY ("availability_id")
          REFERENCES "dsp_availability"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_dsp_availability_days_day" UNIQUE ("availability_id", "day_of_week")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "dsp_availability_intervals" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "day_id" uuid NOT NULL,
        "start_time" time NOT NULL,
        "end_time" time NOT NULL,
        CONSTRAINT "PK_dsp_availability_intervals" PRIMARY KEY ("id"),
        CONSTRAINT "FK_dsp_availability_intervals_day" FOREIGN KEY ("day_id")
          REFERENCES "dsp_availability_days"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_dsp_availability_org_dsp"
      ON "dsp_availability" ("org_id", "dsp_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "dsp_availability_intervals"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "dsp_availability_days"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "dsp_availability"`);
  }
}
