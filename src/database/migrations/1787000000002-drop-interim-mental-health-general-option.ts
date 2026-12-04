import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Removes the interim "Mental health (general)" seed label. The Identified Risks
 * sub-item is seeded as "Mental health" under the "Mental Health" parent, so any
 * row created from the interim label is a system-seeded orphan admins cannot
 * delete from Settings.
 */
export class DropInterimMentalHealthGeneralOption1787000000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "system_configs"
       WHERE "category" = 'CARE_PLAN_OPTION'
         AND "label" = 'Mental health (general)'
         AND "is_system" = true
    `);
  }

  public async down(): Promise<void> {
    // Interim label is intentionally not restored.
  }
}
