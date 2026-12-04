import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHoursPoolsAndExternalProvider1787100000000 implements MigrationInterface {
  name = 'AddHoursPoolsAndExternalProvider1787100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // --- patient_pool_allocations ---
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "patient_pool_allocations" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "pool_key" varchar(30) NOT NULL,
        "monthly_allocation" numeric(10,2) NOT NULL DEFAULT 0,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now(),
        CONSTRAINT "PK_patient_pool_allocations" PRIMARY KEY ("id"),
        CONSTRAINT "FK_patient_pool_allocations_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_patient_pool_allocation_patient_pool"
          UNIQUE ("patient_id", "pool_key")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_pool_allocations_patient_id"
      ON "patient_pool_allocations" ("patient_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_pool_allocations_org_id"
      ON "patient_pool_allocations" ("org_id")
    `);

    // --- patient_pool_monthly_buckets ---
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "patient_pool_monthly_buckets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "pool_key" varchar(30) NOT NULL,
        "month_key" varchar(7) NOT NULL,
        "starting_balance" numeric(10,2) NOT NULL,
        "current_balance" numeric(10,2) NOT NULL,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now(),
        CONSTRAINT "PK_patient_pool_monthly_buckets" PRIMARY KEY ("id"),
        CONSTRAINT "FK_patient_pool_monthly_buckets_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_patient_pool_monthly_bucket_patient_pool_month"
          UNIQUE ("patient_id", "pool_key", "month_key")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_pool_monthly_buckets_patient_id"
      ON "patient_pool_monthly_buckets" ("patient_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_pool_monthly_buckets_org_pool_month"
      ON "patient_pool_monthly_buckets" ("org_id", "pool_key", "month_key")
    `);

    // --- pool_key on patient_hours_adjustments ---
    await queryRunner.query(`
      ALTER TABLE "patient_hours_adjustments"
      ADD COLUMN IF NOT EXISTS "pool_key" varchar(30)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_hours_adjustments_pool_key"
      ON "patient_hours_adjustments" ("patient_id", "pool_key")
    `);

    // --- provider on care_staffing_intervals ---
    await queryRunner.query(`
      ALTER TABLE "care_staffing_intervals"
      ADD COLUMN IF NOT EXISTS "provider" varchar(20)
    `);

    await queryRunner.query(`
      UPDATE "care_staffing_intervals"
      SET "provider" = 'INTERNAL'
      WHERE "provider" IS NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "care_staffing_intervals"
      ALTER COLUMN "provider" SET DEFAULT 'INTERNAL',
      ALTER COLUMN "provider" SET NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // --- provider ---
    await queryRunner.query(`
      ALTER TABLE "care_staffing_intervals"
      DROP COLUMN IF EXISTS "provider"
    `);

    // --- pool_key ---
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_patient_hours_adjustments_pool_key"
    `);
    await queryRunner.query(`
      ALTER TABLE "patient_hours_adjustments"
      DROP COLUMN IF EXISTS "pool_key"
    `);

    // --- patient_pool_monthly_buckets ---
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_patient_pool_monthly_buckets_org_pool_month"
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_patient_pool_monthly_buckets_patient_id"
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS "patient_pool_monthly_buckets"
    `);

    // --- patient_pool_allocations ---
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_patient_pool_allocations_org_id"
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_patient_pool_allocations_patient_id"
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS "patient_pool_allocations"
    `);
  }
}
