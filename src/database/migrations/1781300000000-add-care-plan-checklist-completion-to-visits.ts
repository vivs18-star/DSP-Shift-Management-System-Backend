import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCarePlanChecklistCompletionToVisits1781300000000 implements MigrationInterface {
  name = 'AddCarePlanChecklistCompletionToVisits1781300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "care_plan_checklist_completion" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN IF EXISTS "care_plan_checklist_completion"`,
    );
  }
}
