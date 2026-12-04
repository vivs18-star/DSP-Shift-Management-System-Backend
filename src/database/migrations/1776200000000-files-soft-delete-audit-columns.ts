import { MigrationInterface, QueryRunner } from 'typeorm';

export class FilesSoftDeleteAuditColumns1776200000000 implements MigrationInterface {
  name = 'FilesSoftDeleteAuditColumns1776200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const tableExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'files'`,
    );
    if (tableExists.length === 0) return;

    // Who uploaded is `uploaded_by_user_id` only — drop redundant audit cols if an older revision added them.
    await queryRunner.query(
      `ALTER TABLE "files" DROP COLUMN IF EXISTS "created_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" DROP COLUMN IF EXISTS "updated_by"`,
    );

    const auditCols = ['deleted_by'] as const;
    for (const col of auditCols) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'files' AND column_name = '${col}'`,
      );
      if (exists.length === 0) {
        await queryRunner.query(
          `ALTER TABLE "files" ADD "${col}" UUID REFERENCES "users"("id") ON DELETE SET NULL`,
        );
        console.log(`✅ Added ${col} to files`);
      }
    }

    const deletedAtExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'files' AND column_name = 'deleted_at'`,
    );
    if (deletedAtExists.length === 0) {
      await queryRunner.query(`ALTER TABLE "files" ADD "deleted_at" TIMESTAMP`);
      await queryRunner.query(
        `CREATE INDEX "IDX_files_deleted_at" ON "files" ("deleted_at")`,
      );
      console.log('✅ Added deleted_at to files');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const tableExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'files'`,
    );
    if (tableExists.length === 0) return;

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_files_deleted_at"`);
    await queryRunner.query(
      `ALTER TABLE "files" DROP COLUMN IF EXISTS "deleted_at"`,
    );
    for (const col of ['deleted_by'] as const) {
      await queryRunner.query(
        `ALTER TABLE "files" DROP COLUMN IF EXISTS "${col}"`,
      );
    }
  }
}
