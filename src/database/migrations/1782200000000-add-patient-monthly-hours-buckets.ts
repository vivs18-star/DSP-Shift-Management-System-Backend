import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPatientMonthlyHoursBuckets1782200000000 implements MigrationInterface {
  name = 'AddPatientMonthlyHoursBuckets1782200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "patient_hours_monthly_buckets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "month_key" varchar(7) NOT NULL,
        "starting_balance" numeric(10,2) NOT NULL,
        "current_balance" numeric(10,2) NOT NULL,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now(),
        CONSTRAINT "PK_patient_hours_monthly_buckets" PRIMARY KEY ("id"),
        CONSTRAINT "FK_patient_hours_monthly_buckets_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_patient_hours_monthly_bucket_patient_month"
          UNIQUE ("patient_id", "month_key")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_hours_monthly_buckets_patient_id"
      ON "patient_hours_monthly_buckets" ("patient_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_hours_monthly_buckets_org_month"
      ON "patient_hours_monthly_buckets" ("org_id", "month_key")
    `);

    await queryRunner.query(`
      ALTER TABLE "patient_hours_adjustments"
      ADD COLUMN IF NOT EXISTS "month_key" varchar(7)
    `);

    await queryRunner.query(`
      UPDATE "patient_hours_adjustments"
      SET "month_key" = TO_CHAR("created_at" AT TIME ZONE 'UTC', 'YYYY-MM')
      WHERE "month_key" IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_hours_adjustments_month_key"
      ON "patient_hours_adjustments" ("patient_id", "month_key")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_patient_hours_adjustments_month_key"`,
    );
    await queryRunner.query(`
      ALTER TABLE "patient_hours_adjustments"
      DROP COLUMN IF EXISTS "month_key"
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_patient_hours_monthly_buckets_org_month"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_patient_hours_monthly_buckets_patient_id"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "patient_hours_monthly_buckets"`,
    );
  }
}
