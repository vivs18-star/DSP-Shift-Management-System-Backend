import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVersionStatusAndNotes1780000000008 implements MigrationInterface {
  name = 'AddVersionStatusAndNotes1780000000008';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const addColumnIfMissing = async (col: string, definition: string) => {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_name = 'form_template_versions' AND column_name = '${col}'`,
      );
      if (exists.length === 0) {
        await queryRunner.query(
          `ALTER TABLE "form_template_versions" ADD COLUMN "${col}" ${definition}`,
        );
      }
    };

    await addColumnIfMissing(
      'status',
      `character varying(20) NOT NULL DEFAULT 'PUBLISHED'`,
    );
    await addColumnIfMissing('notes', 'text');
    await addColumnIfMissing('created_at', 'TIMESTAMP NOT NULL DEFAULT now()');
    await addColumnIfMissing('updated_at', 'TIMESTAMP NOT NULL DEFAULT now()');

    await addColumnIfMissing('created_by', 'uuid');
    const hasFk = await queryRunner.query(
      `SELECT 1 FROM information_schema.table_constraints
       WHERE constraint_name = 'FK_form_template_versions_created_by'`,
    );
    if (hasFk.length === 0) {
      await queryRunner.query(
        `ALTER TABLE "form_template_versions"
         ADD CONSTRAINT "FK_form_template_versions_created_by"
         FOREIGN KEY ("created_by") REFERENCES "users"("id")
         ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
    }

    await queryRunner.query(
      `ALTER TABLE "form_template_versions"
       ALTER COLUMN "published_at" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions"
       ALTER COLUMN "published_at" DROP DEFAULT`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "form_template_versions"
       ALTER COLUMN "published_at" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions"
       ALTER COLUMN "published_at" SET DEFAULT now()`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions" DROP CONSTRAINT IF EXISTS "FK_form_template_versions_created_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions" DROP COLUMN IF EXISTS "created_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions" DROP COLUMN IF EXISTS "updated_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions" DROP COLUMN IF EXISTS "created_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions" DROP COLUMN IF EXISTS "notes"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions" DROP COLUMN IF EXISTS "status"`,
    );
  }
}
