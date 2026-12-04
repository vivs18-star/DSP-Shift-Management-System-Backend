import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RG-MOB-06: emergency plans carry an explicit lifecycle status and version so a
 * changed (SUPERSEDED) or withdrawn (WITHDRAWN) plan is never served as the
 * current approved plan — online or from an offline cache.
 * Existing rows are treated as APPROVED (they are what DSPs see today).
 */
export class AddEmergencyPlanStatusVersioning1792600000000
  implements MigrationInterface
{
  name = 'AddEmergencyPlanStatusVersioning1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "emergency_plans"
      ADD COLUMN IF NOT EXISTS "status" character varying(20) NOT NULL DEFAULT 'APPROVED'
    `);
    await queryRunner.query(`
      ALTER TABLE "emergency_plans"
      ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 1
    `);
    await queryRunner.query(`
      ALTER TABLE "emergency_plans"
      ADD COLUMN IF NOT EXISTS "status_changed_at" TIMESTAMP WITH TIME ZONE
    `);
    await queryRunner.query(`
      ALTER TABLE "emergency_plans"
      ADD COLUMN IF NOT EXISTS "superseded_by_plan_id" uuid
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_emergency_plans_superseded_by'
        ) THEN
          ALTER TABLE "emergency_plans"
          ADD CONSTRAINT "FK_emergency_plans_superseded_by"
          FOREIGN KEY ("superseded_by_plan_id") REFERENCES "emergency_plans"("id")
          ON DELETE SET NULL;
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_emergency_plans_org_status"
      ON "emergency_plans" ("org_id", "status")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_emergency_plans_org_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "emergency_plans" DROP CONSTRAINT IF EXISTS "FK_emergency_plans_superseded_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "emergency_plans" DROP COLUMN IF EXISTS "superseded_by_plan_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "emergency_plans" DROP COLUMN IF EXISTS "status_changed_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "emergency_plans" DROP COLUMN IF EXISTS "version"`,
    );
    await queryRunner.query(
      `ALTER TABLE "emergency_plans" DROP COLUMN IF EXISTS "status"`,
    );
  }
}
