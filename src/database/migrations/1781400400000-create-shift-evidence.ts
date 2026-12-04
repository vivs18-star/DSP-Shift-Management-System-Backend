import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateShiftEvidence1781400400000 implements MigrationInterface {
  name = 'CreateShiftEvidence1781400400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE shift_evidence (
        id uuid PRIMARY KEY,
        shift_id uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        type varchar(16) NOT NULL,
        content text,
        transcript_text text,
        file_id uuid,
        linked_item_id uuid REFERENCES shift_care_plan_items(id) ON DELETE SET NULL,
        created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        created_at timestamp NOT NULL DEFAULT now(),
        deleted_at timestamp,
        CONSTRAINT shift_evidence_file_required_chk CHECK (
          NOT (type IN ('VOICE','IMAGE')) OR file_id IS NOT NULL
        ),
        CONSTRAINT shift_evidence_content_required_chk CHECK (
          NOT (type IN ('NOTEPAD','NOTE'))
          OR (content IS NOT NULL AND length(trim(content)) > 0)
        )
      )
    `);
    await queryRunner.query(`
      CREATE INDEX shift_evidence_shift_created_idx
        ON shift_evidence (shift_id, created_at)
        WHERE deleted_at IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX shift_evidence_linked_item_idx
        ON shift_evidence (linked_item_id)
        WHERE deleted_at IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS shift_evidence CASCADE`);
  }
}
