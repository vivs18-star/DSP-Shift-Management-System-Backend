import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddShiftCarePlanItemCategoryFields1786100000001 implements MigrationInterface {
  name = 'AddShiftCarePlanItemCategoryFields1786100000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "shift_care_plan_items" ADD COLUMN IF NOT EXISTS "category" character varying(32) DEFAULT 'CHECKLIST'`,
    );
    await queryRunner.query(
      `ALTER TABLE "shift_care_plan_items" ADD COLUMN IF NOT EXISTS "category_color" character varying(32)`,
    );
    await queryRunner.query(
      `ALTER TABLE "shift_care_plan_items" ADD COLUMN IF NOT EXISTS "time_required" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "shift_care_plan_items" DROP COLUMN IF EXISTS "time_required"`,
    );
    await queryRunner.query(
      `ALTER TABLE "shift_care_plan_items" DROP COLUMN IF EXISTS "category_color"`,
    );
    await queryRunner.query(
      `ALTER TABLE "shift_care_plan_items" DROP COLUMN IF EXISTS "category"`,
    );
  }
}
