import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUuidIdsToCarePlanLabels1781500000000 implements MigrationInterface {
  name = 'AddUuidIdsToCarePlanLabels1781500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add a stable UUID "id" to every care_plan_labels entry that
    // is an object but doesn't already have an "id" field.
    await queryRunner.query(`
      UPDATE patients
      SET care_plan_labels = (
        SELECT jsonb_agg(
          CASE
            WHEN jsonb_typeof(elem) = 'object' AND NOT (elem ? 'id')
            THEN elem || jsonb_build_object('id', gen_random_uuid()::text)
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
          WHERE jsonb_typeof(e) = 'object' AND NOT (e ? 'id')
        )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove the "id" field from care_plan_labels entries.
    await queryRunner.query(`
      UPDATE patients
      SET care_plan_labels = (
        SELECT jsonb_agg(elem - 'id')
        FROM jsonb_array_elements(care_plan_labels) AS elem
      )
      WHERE care_plan_labels IS NOT NULL
        AND jsonb_array_length(care_plan_labels) > 0
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(care_plan_labels) AS e
          WHERE e ? 'id'
        )
    `);
  }
}
