import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEffectiveDateToFiles1782200000000 implements MigrationInterface {
  name = 'AddEffectiveDateToFiles1782200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "files"
      ADD COLUMN IF NOT EXISTS "effective_date" date
    `);

    await queryRunner.query(`
      UPDATE "files"
      SET "effective_date" = COALESCE("effective_date", DATE("created_at"))
      WHERE "effective_date" IS NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "files"
      ALTER COLUMN "effective_date" SET NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_files_org_effective_date"
      ON "files" ("org_id", "effective_date")
      WHERE "deleted_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_files_org_effective_date"`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" DROP COLUMN IF EXISTS "effective_date"`,
    );
  }
}
