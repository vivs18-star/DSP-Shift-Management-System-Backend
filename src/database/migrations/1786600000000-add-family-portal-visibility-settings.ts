import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFamilyPortalVisibilitySettings1786600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE organizations
        ADD COLUMN IF NOT EXISTS family_current_shift_notes_visible BOOLEAN NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS family_previous_shift_notes_visible BOOLEAN NOT NULL DEFAULT true
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE organizations
        DROP COLUMN IF EXISTS family_previous_shift_notes_visible,
        DROP COLUMN IF EXISTS family_current_shift_notes_visible
    `);
  }
}
