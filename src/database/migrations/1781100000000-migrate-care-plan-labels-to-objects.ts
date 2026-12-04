import { MigrationInterface, QueryRunner } from 'typeorm';

export class MigrateCarePlanLabelsToObjects1781100000000 implements MigrationInterface {
  name = 'MigrateCarePlanLabelsToObjects1781100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Convert existing string[] entries (e.g. ["label1", "label2"])
    // into the richer object format [{ "label": "label1" }, { "label": "label2" }].
    // Rows that already contain objects (have a "label" key) are left untouched.
    await queryRunner.query(`
      UPDATE patients
      SET care_plan_labels = (
        SELECT jsonb_agg(
          CASE
            WHEN jsonb_typeof(elem) = 'string'
            THEN jsonb_build_object('label', elem #>> '{}')
            ELSE elem
          END
        )
        FROM jsonb_array_elements(care_plan_labels) AS elem
      )
      WHERE care_plan_labels IS NOT NULL
        AND jsonb_array_length(care_plan_labels) > 0
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(care_plan_labels) AS e
          WHERE jsonb_typeof(e) = 'string'
        )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert objects back to simple strings by extracting the label field.
    await queryRunner.query(`
      UPDATE patients
      SET care_plan_labels = (
        SELECT jsonb_agg(elem ->> 'label')
        FROM jsonb_array_elements(care_plan_labels) AS elem
      )
      WHERE care_plan_labels IS NOT NULL
        AND jsonb_array_length(care_plan_labels) > 0
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(care_plan_labels) AS e
          WHERE jsonb_typeof(e) = 'object'
        )
    `);
  }
}
