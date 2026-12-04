import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiIncidentDetection1785000000000 implements MigrationInterface {
  name = 'AddAiIncidentDetection1785000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        ADD COLUMN IF NOT EXISTS ai_incident_detected boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS ai_incident_payload jsonb NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        DROP COLUMN IF EXISTS ai_incident_payload,
        DROP COLUMN IF EXISTS ai_incident_detected
    `);
  }
}
