import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A seeded sub-item whose label matched its parent case-insensitively resolved
 * to the parent row and set `parentId` to that row's own id. Clear the bad
 * reference so lazy seeding can restore the parent flag.
 */
export class RepairSelfParentedCarePlanOptions1787000000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "system_configs"
         SET "metadata" = jsonb_set(
               jsonb_set("metadata", '{parentId}', 'null'::jsonb, true),
               '{isParent}', 'true'::jsonb, true
             )
       WHERE "category" = 'CARE_PLAN_OPTION'
         AND "metadata" IS NOT NULL
         AND "metadata"->>'parentId' = "id"::text
    `);
  }

  public async down(): Promise<void> {
    // Data repair only; the previous self-referencing state is not restorable.
  }
}
