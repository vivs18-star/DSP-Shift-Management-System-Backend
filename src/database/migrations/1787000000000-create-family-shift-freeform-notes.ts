import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateFamilyShiftFreeformNotes1787000000000 implements MigrationInterface {
  name = 'CreateFamilyShiftFreeformNotes1787000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE family_shift_freeform_notes (
        id uuid PRIMARY KEY,
        org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        visit_id uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        shift_care_plan_item_id uuid REFERENCES shift_care_plan_items(id) ON DELETE CASCADE,
        author_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        note_scope varchar(16) NOT NULL DEFAULT 'SHIFT',
        content text NOT NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now(),
        CONSTRAINT family_shift_freeform_notes_content_chk CHECK (
          length(trim(content)) > 0
        )
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX family_shift_freeform_notes_shift_scope_unique
        ON family_shift_freeform_notes (visit_id, author_user_id)
        WHERE note_scope = 'SHIFT'
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX family_shift_freeform_notes_checklist_scope_unique
        ON family_shift_freeform_notes (visit_id, author_user_id)
        WHERE note_scope = 'CHECKLIST'
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX family_shift_freeform_notes_item_scope_unique
        ON family_shift_freeform_notes (shift_care_plan_item_id, author_user_id)
        WHERE note_scope = 'ITEM'
    `);

    await queryRunner.query(`
      CREATE INDEX family_shift_freeform_notes_visit_idx
        ON family_shift_freeform_notes (visit_id, author_user_id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS family_shift_freeform_notes CASCADE`,
    );
  }
}
