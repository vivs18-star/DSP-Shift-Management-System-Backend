import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPatientMileageAllotment1786900000000 implements MigrationInterface {
  name = 'AddPatientMileageAllotment1786900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "available_miles" numeric(10,2),
      ADD COLUMN IF NOT EXISTS "monthly_miles_allocation" numeric(10,2)
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "patient_miles_monthly_buckets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "month_key" varchar(7) NOT NULL,
        "starting_balance" numeric(10,2) NOT NULL,
        "current_balance" numeric(10,2) NOT NULL,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now(),
        CONSTRAINT "PK_patient_miles_monthly_buckets" PRIMARY KEY ("id"),
        CONSTRAINT "FK_patient_miles_monthly_buckets_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_patient_miles_monthly_bucket_patient_month"
          UNIQUE ("patient_id", "month_key")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_miles_monthly_buckets_patient_id"
      ON "patient_miles_monthly_buckets" ("patient_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_miles_monthly_buckets_org_month"
      ON "patient_miles_monthly_buckets" ("org_id", "month_key")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "patient_miles_adjustments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "adjustment_type" varchar(32) NOT NULL,
        "miles_delta" numeric(10,2) NOT NULL DEFAULT 0,
        "balance_before" numeric(10,2) NOT NULL,
        "balance_after" numeric(10,2) NOT NULL,
        "note" text,
        "visit_id" uuid,
        "created_by" uuid,
        "month_key" varchar(7),
        "created_at" timestamp NOT NULL DEFAULT now(),
        CONSTRAINT "PK_patient_miles_adjustments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_patient_miles_adjustments_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_miles_adjustments_month_key"
      ON "patient_miles_adjustments" ("patient_id", "month_key")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_miles_adjustments_visit_id"
      ON "patient_miles_adjustments" ("visit_id")
    `);

    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "mileage_subtracted" boolean NOT NULL DEFAULT false
    `);

    await queryRunner.query(`
      ALTER TABLE "organizations"
      ADD COLUMN IF NOT EXISTS "mileage_low_balance_threshold" numeric(10,2) DEFAULT 10
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "organizations"
      DROP COLUMN IF EXISTS "mileage_low_balance_threshold"
    `);

    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "mileage_subtracted"
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_patient_miles_adjustments_visit_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_patient_miles_adjustments_month_key"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "patient_miles_adjustments"`);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_patient_miles_monthly_buckets_org_month"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_patient_miles_monthly_buckets_patient_id"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "patient_miles_monthly_buckets"`,
    );

    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "monthly_miles_allocation",
      DROP COLUMN IF EXISTS "available_miles"
    `);
  }
}
