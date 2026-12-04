import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddIsRequiredToShiftCarePlanItems1792500000000
  implements MigrationInterface
{
  name = 'AddIsRequiredToShiftCarePlanItems1792500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_items"
      ADD COLUMN IF NOT EXISTS "is_required" BOOLEAN NOT NULL DEFAULT FALSE
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_items"
      DROP COLUMN IF EXISTS "is_required"
    `);
  }
}
