import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddShiftCarePlanItemHelpTextFields1786200000001 implements MigrationInterface {
  name = 'AddShiftCarePlanItemHelpTextFields1786200000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "shift_care_plan_items" ADD COLUMN IF NOT EXISTS "comment_help_text" character varying(200)`,
    );
    await queryRunner.query(
      `ALTER TABLE "shift_care_plan_items" ADD COLUMN IF NOT EXISTS "time_help_text" character varying(200)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "shift_care_plan_items" DROP COLUMN IF EXISTS "time_help_text"`,
    );
    await queryRunner.query(
      `ALTER TABLE "shift_care_plan_items" DROP COLUMN IF EXISTS "comment_help_text"`,
    );
  }
}
