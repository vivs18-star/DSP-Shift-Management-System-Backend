import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddClientHoursAndAdjustments1780800000000 implements MigrationInterface {
  name = 'AddClientHoursAndAdjustments1780800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "date_of_service" date DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS "monthly_hours_allocation" numeric(10,2) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS "last_hours_reset_at" timestamp DEFAULT NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "patient_hours_adjustments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "adjustment_type" varchar(32) NOT NULL,
        "hours_delta" numeric(10,2) NOT NULL DEFAULT 0,
        "balance_before" numeric(10,2) NOT NULL,
        "balance_after" numeric(10,2) NOT NULL,
        "note" text,
        "visit_id" uuid,
        "created_by" uuid,
        "created_at" timestamp NOT NULL DEFAULT now(),
        CONSTRAINT "PK_patient_hours_adjustments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_patient_hours_adjustments_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_hours_adjustments_patient_id"
      ON "patient_hours_adjustments" ("patient_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_hours_adjustments_visit_id"
      ON "patient_hours_adjustments" ("visit_id") WHERE visit_id IS NOT NULL
    `);

    const roles = await queryRunner.query(
      `SELECT id, slug FROM "roles" WHERE slug IN ('SUPERADMIN', 'ADMIN')`,
    );

    for (const role of roles) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM "role_permissions" WHERE "role_id" = $1 AND "module" = $2`,
        [role.id, 'CLIENT_HOURS'],
      );
      if (exists.length > 0) continue;

      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
         VALUES ($1, $2, true, true, true, true)`,
        [role.id, 'CLIENT_HOURS'],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "role_permissions" WHERE "module" = 'CLIENT_HOURS'`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_patient_hours_adjustments_visit_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "patient_hours_adjustments"`);
    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "last_hours_reset_at",
      DROP COLUMN IF EXISTS "monthly_hours_allocation",
      DROP COLUMN IF EXISTS "date_of_service"
    `);
  }
}
