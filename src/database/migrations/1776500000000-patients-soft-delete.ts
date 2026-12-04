import { MigrationInterface, QueryRunner } from 'typeorm';

export class PatientsSoftDelete1776500000000 implements MigrationInterface {
  name = 'PatientsSoftDelete1776500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'patients' AND column_name = 'deleted_at'`,
    );
    if (exists.length === 0) {
      await queryRunner.query(
        `ALTER TABLE "patients" ADD "deleted_at" TIMESTAMP WITH TIME ZONE`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_patients_deleted_at" ON "patients" ("deleted_at")`,
      );
      console.log('✅ Added deleted_at to patients');
    } else {
      console.log('ℹ️ deleted_at already exists on patients, skipping');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_patients_deleted_at"`);
    await queryRunner.query(
      `ALTER TABLE "patients" DROP COLUMN IF EXISTS "deleted_at"`,
    );
  }
}
