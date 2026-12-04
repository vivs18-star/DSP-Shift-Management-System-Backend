import { MigrationInterface, QueryRunner } from 'typeorm';

export class FilesTagsAndVersioning1776300000000 implements MigrationInterface {
  name = 'FilesTagsAndVersioning1776300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const tableExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'files'`,
    );
    if (tableExists.length === 0) return;

    const col = async (name: string) => {
      const r = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'files' AND column_name = $1`,
        [name],
      );
      return r.length > 0;
    };

    if (!(await col('tags'))) {
      await queryRunner.query(`
        ALTER TABLE "files" ADD "tags" text[] NOT NULL DEFAULT ARRAY[]::text[]
      `);
    }

    if (!(await col('document_id'))) {
      await queryRunner.query(`ALTER TABLE "files" ADD "document_id" uuid`);
      await queryRunner.query(
        `UPDATE "files" SET "document_id" = "id" WHERE "document_id" IS NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE "files" ALTER COLUMN "document_id" SET NOT NULL`,
      );
    }

    if (!(await col('version_number'))) {
      await queryRunner.query(`
        ALTER TABLE "files" ADD "version_number" integer NOT NULL DEFAULT 1
      `);
    }

    if (!(await col('is_current'))) {
      await queryRunner.query(`
        ALTER TABLE "files" ADD "is_current" boolean NOT NULL DEFAULT true
      `);
    }

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_files_document_id" ON "files" ("document_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_files_org_is_current" ON "files" ("org_id", "is_current") WHERE "deleted_at" IS NULL`,
    );

    console.log('✅ files: tags, document_id, version_number, is_current');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const tableExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'files'`,
    );
    if (tableExists.length === 0) return;

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_files_org_is_current"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_files_document_id"`);
    await queryRunner.query(
      `ALTER TABLE "files" DROP COLUMN IF EXISTS "is_current"`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" DROP COLUMN IF EXISTS "version_number"`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" DROP COLUMN IF EXISTS "document_id"`,
    );
    await queryRunner.query(`ALTER TABLE "files" DROP COLUMN IF EXISTS "tags"`);
  }
}
