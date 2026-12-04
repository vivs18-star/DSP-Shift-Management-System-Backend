import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiValidationFieldsToVisits1782100000000 implements MigrationInterface {
  name = 'AddAiValidationFieldsToVisits1782100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        ADD COLUMN IF NOT EXISTS ai_validation_status VARCHAR(20),
        ADD COLUMN IF NOT EXISTS ai_missing_care_plans JSONB,
        ADD COLUMN IF NOT EXISTS ai_force_submitted BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS ai_summary TEXT,
        ADD COLUMN IF NOT EXISTS ai_validated_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS ai_validation_error TEXT
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        DROP COLUMN IF EXISTS ai_validation_error,
        DROP COLUMN IF EXISTS ai_validated_at,
        DROP COLUMN IF EXISTS ai_summary,
        DROP COLUMN IF EXISTS ai_force_submitted,
        DROP COLUMN IF EXISTS ai_missing_care_plans,
        DROP COLUMN IF EXISTS ai_validation_status
    `);
  }
}
