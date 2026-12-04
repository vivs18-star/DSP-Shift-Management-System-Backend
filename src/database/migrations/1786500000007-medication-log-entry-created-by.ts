import { MigrationInterface, QueryRunner } from 'typeorm';

export class MedicationLogEntryCreatedBy1786500000007 implements MigrationInterface {
  name = 'MedicationLogEntryCreatedBy1786500000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "medication_log_entries"
      ADD COLUMN IF NOT EXISTS "created_by_user_id" uuid NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_medication_log_entries_created_by"
      ON "medication_log_entries" ("created_by_user_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_medication_log_entries_created_by"`,
    );
    await queryRunner.query(`
      ALTER TABLE "medication_log_entries"
      DROP COLUMN IF EXISTS "created_by_user_id"
    `);
  }
}
