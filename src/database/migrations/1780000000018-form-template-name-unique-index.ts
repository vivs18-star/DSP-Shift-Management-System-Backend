import { MigrationInterface, QueryRunner } from 'typeorm';

export class FormTemplateNameUniqueIndex1780000000013 implements MigrationInterface {
  name = 'FormTemplateNameUniqueIndex1780000000013';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const duplicateSummary = await queryRunner.query(`
      SELECT COUNT(*)::int AS count
      FROM (
        SELECT 1
        FROM "form_templates"
        WHERE "deleted_at" IS NULL
        GROUP BY "org_id", lower(trim("name"))
        HAVING COUNT(*) > 1
      ) duplicates
    `);

    const duplicateGroupCount = Number(duplicateSummary?.[0]?.count ?? 0);
    if (duplicateGroupCount > 0) {
      throw new Error(
        `Cannot create form templates name unique index. Resolve ${duplicateGroupCount} duplicate active template name group(s) first.`,
      );
    }

    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_form_templates_org_name_active"`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_form_templates_org_name_active"
      ON "form_templates" ("org_id", lower(trim("name")))
      WHERE "deleted_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_form_templates_org_name_active"`,
    );
  }
}
