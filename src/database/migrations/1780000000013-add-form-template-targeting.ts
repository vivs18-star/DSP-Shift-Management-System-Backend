import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFormTemplateTargeting1780000000010 implements MigrationInterface {
  name = 'AddFormTemplateTargeting1780000000010';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const addColumnIfMissing = async (col: string, definition: string) => {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_name = 'form_templates' AND column_name = '${col}'`,
      );
      if (exists.length === 0) {
        await queryRunner.query(
          `ALTER TABLE "form_templates" ADD COLUMN "${col}" ${definition}`,
        );
      }
    };

    await addColumnIfMissing(
      'target_all_entities',
      `boolean NOT NULL DEFAULT true`,
    );
    await addColumnIfMissing(
      'target_entity_ids',
      `uuid[] NOT NULL DEFAULT '{}'::uuid[]`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "form_templates" DROP COLUMN IF EXISTS "target_entity_ids"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_templates" DROP COLUMN IF EXISTS "target_all_entities"`,
    );
  }
}
