import { MigrationInterface, QueryRunner } from 'typeorm';

export class ExtendShiftEmergencyReports1791600000000 implements MigrationInterface {
  name = 'ExtendShiftEmergencyReports1791600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "shift_emergency_reports"
        DROP COLUMN IF EXISTS "longitude",
        DROP COLUMN IF EXISTS "latitude"
    `);

    await queryRunner.query(`
      ALTER TABLE "shift_emergency_reports"
        ADD COLUMN IF NOT EXISTS "emergency_category" varchar(255),
        ADD COLUMN IF NOT EXISTS "emergency_plan_id" uuid,
        ADD COLUMN IF NOT EXISTS "emergency_plan_name" varchar(255),
        ADD COLUMN IF NOT EXISTS "plan_template_version" integer,
        ADD COLUMN IF NOT EXISTS "action_item_id" uuid,
        ADD COLUMN IF NOT EXISTS "staff_notified" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "notification_status" varchar(32)
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_shift_emergency_reports_plan'
        ) THEN
          ALTER TABLE "shift_emergency_reports"
            ADD CONSTRAINT "FK_shift_emergency_reports_plan"
            FOREIGN KEY ("emergency_plan_id") REFERENCES "emergency_plans"("id")
            ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_shift_emergency_reports_action_item'
        ) THEN
          ALTER TABLE "shift_emergency_reports"
            ADD CONSTRAINT "FK_shift_emergency_reports_action_item"
            FOREIGN KEY ("action_item_id") REFERENCES "action_items"("id")
            ON DELETE SET NULL;
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "shift_emergency_reports"
        DROP CONSTRAINT IF EXISTS "FK_shift_emergency_reports_action_item"
    `);
    await queryRunner.query(`
      ALTER TABLE "shift_emergency_reports"
        DROP CONSTRAINT IF EXISTS "FK_shift_emergency_reports_plan"
    `);
    await queryRunner.query(`
      ALTER TABLE "shift_emergency_reports"
        DROP COLUMN IF EXISTS "notification_status",
        DROP COLUMN IF EXISTS "staff_notified",
        DROP COLUMN IF EXISTS "action_item_id",
        DROP COLUMN IF EXISTS "plan_template_version",
        DROP COLUMN IF EXISTS "emergency_plan_name",
        DROP COLUMN IF EXISTS "emergency_plan_id",
        DROP COLUMN IF EXISTS "emergency_category"
    `);
  }
}
