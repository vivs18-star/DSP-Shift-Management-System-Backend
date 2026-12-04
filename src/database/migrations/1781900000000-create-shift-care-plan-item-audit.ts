import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateShiftCarePlanItemAudit1781900000000 implements MigrationInterface {
  name = 'CreateShiftCarePlanItemAudit1781900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE shift_care_plan_item_audit (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        item_id uuid NOT NULL REFERENCES shift_care_plan_items(id) ON DELETE CASCADE,
        visit_id uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        item_label text NOT NULL,
        ai_suggested_text text,
        final_saved_text text,
        action_status varchar(32) NOT NULL,
        actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX shift_care_plan_item_audit_item_created_idx
        ON shift_care_plan_item_audit (item_id, created_at DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX shift_care_plan_item_audit_visit_created_idx
        ON shift_care_plan_item_audit (visit_id, created_at DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS shift_care_plan_item_audit`);
  }
}
