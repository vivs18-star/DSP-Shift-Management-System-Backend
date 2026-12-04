import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1790900000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1786940000000-add-patient-safe-zones already adds this column.
    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "safe_zones" jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Column stays owned by 1786940000000-add-patient-safe-zones.
    void queryRunner;
    await Promise.resolve();
  }
}
