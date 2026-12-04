import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCarePlanCustomOptionsToPatients1782300000000 implements MigrationInterface {
  name = 'AddCarePlanCustomOptionsToPatients1782300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "care_plan_custom_options" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "patients" DROP COLUMN IF EXISTS "care_plan_custom_options"`,
    );
  }
}
