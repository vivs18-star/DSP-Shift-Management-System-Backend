import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddClientCarePlanAssignmentsToPatientAndVisits1781000000000 implements MigrationInterface {
  name = 'AddClientCarePlanAssignmentsToPatientAndVisits1781000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "care_plan_template_ids" uuid[] NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "care_plan_submission_ids" uuid[] NOT NULL DEFAULT '{}'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN IF EXISTS "care_plan_submission_ids"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patients" DROP COLUMN IF EXISTS "care_plan_template_ids"`,
    );
  }
}
