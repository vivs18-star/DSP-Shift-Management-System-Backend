import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Retires the two legacy care supports categories that the tiered categories
 * replace: `Goals` -> `Desired Outcomes/Goals` and `Support Needs` ->
 * `Support Needs (ADL/IADL)`. `Checklist` stays; it remains the default
 * grouping for items that carry no category.
 *
 * Everything already assigned to a retired category is remapped first (option
 * rows, client care plans, and shift snapshots) so no item is left pointing at
 * a category that no longer exists.
 */
export class RetireLegacyCarePlanCategories1787000000003 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // A target category can be missing when an org has not fetched settings
    // since the tiered categories shipped, so lazy seeding never ran for it.
    await queryRunner.query(`
      INSERT INTO "system_configs"
        ("org_id", "category", "label", "is_system", "is_active", "sort_order", "metadata")
      SELECT DISTINCT legacy."org_id",
             'CARE_PLAN_CATEGORY',
             target."label",
             true,
             true,
             legacy."sort_order",
             jsonb_build_object('key', target."key", 'color', target."color")
        FROM "system_configs" legacy
        JOIN (
          VALUES
            ('SUPPORT_NEEDS', 'Support Needs (ADL/IADL)', 'SUPPORT_NEEDS_ADL_IADL', '#FFD6F5'),
            ('GOALS', 'Desired Outcomes/Goals', 'DESIRED_OUTCOMES_GOALS', '#BFDBFE')
        ) AS target("legacy_key", "label", "key", "color")
          ON target."legacy_key" = legacy."metadata"->>'key'
       WHERE legacy."category" = 'CARE_PLAN_CATEGORY'
         AND legacy."deleted_at" IS NULL
         AND NOT EXISTS (
           SELECT 1
             FROM "system_configs" existing
            WHERE existing."org_id" = legacy."org_id"
              AND existing."category" = 'CARE_PLAN_CATEGORY'
              AND existing."deleted_at" IS NULL
              AND (
                existing."metadata"->>'key' = target."key"
                OR existing."label" = target."label"
              )
         )
    `);

    // Option rows whose label already exists in the target category would break
    // the category-scoped unique index, so they merge into the surviving row.
    await queryRunner.query(`
      CREATE TEMP TABLE "legacy_option_merge" (
        "src_id" uuid PRIMARY KEY,
        "keep_id" uuid NOT NULL
      ) ON COMMIT DROP
    `);

    await queryRunner.query(`
      INSERT INTO "legacy_option_merge" ("src_id", "keep_id")
      SELECT DISTINCT ON (src."id") src."id", keep."id"
        FROM "system_configs" src
        JOIN (
          VALUES
            ('SUPPORT_NEEDS', 'SUPPORT_NEEDS_ADL_IADL'),
            ('GOALS', 'DESIRED_OUTCOMES_GOALS')
        ) AS remap("legacy_key", "key")
          ON remap."legacy_key" = COALESCE(src."metadata"->>'categoryKey', 'CHECKLIST')
        JOIN "system_configs" keep
          ON keep."org_id" = src."org_id"
         AND keep."category" = 'CARE_PLAN_OPTION'
         AND keep."deleted_at" IS NULL
         AND keep."label" = src."label"
         AND COALESCE(keep."metadata"->>'categoryKey', 'CHECKLIST') = remap."key"
       WHERE src."category" = 'CARE_PLAN_OPTION'
         AND src."deleted_at" IS NULL
    `);

    // Sub-items of a merged row follow the row that survives.
    await queryRunner.query(`
      UPDATE "system_configs" child
         SET "metadata" = jsonb_set(
               COALESCE(child."metadata", '{}'::jsonb),
               '{parentId}',
               to_jsonb(merge."keep_id"::text),
               true
             )
        FROM "legacy_option_merge" merge
       WHERE child."category" = 'CARE_PLAN_OPTION'
         AND child."metadata"->>'parentId' = merge."src_id"::text
    `);

    await queryRunner.query(`
      UPDATE "system_configs" src
         SET "deleted_at" = now(),
             "is_active" = false
        FROM "legacy_option_merge" merge
       WHERE src."id" = merge."src_id"
    `);

    await queryRunner.query(`
      UPDATE "system_configs" src
         SET "metadata" = jsonb_set(
               COALESCE(src."metadata", '{}'::jsonb),
               '{categoryKey}',
               to_jsonb(remap."key"),
               true
             )
        FROM (
          VALUES
            ('SUPPORT_NEEDS', 'SUPPORT_NEEDS_ADL_IADL'),
            ('GOALS', 'DESIRED_OUTCOMES_GOALS')
        ) AS remap("legacy_key", "key")
       WHERE src."category" = 'CARE_PLAN_OPTION'
         AND src."deleted_at" IS NULL
         AND COALESCE(src."metadata"->>'categoryKey', 'CHECKLIST') = remap."legacy_key"
    `);

    // Client care plans: category and the snapshotted shade both move across.
    await queryRunner.query(`
      UPDATE "patients" p
         SET "care_plan_labels" = remapped."items"
        FROM (
          SELECT src."id",
                 jsonb_agg(
                   CASE upper(COALESCE(raw."item"->>'category', 'CHECKLIST'))
                     WHEN 'GOALS' THEN jsonb_set(
                            jsonb_set(
                              raw."item",
                              '{category}',
                              '"DESIRED_OUTCOMES_GOALS"'::jsonb,
                              true
                            ),
                            '{categoryColor}',
                            to_jsonb(goals."color"),
                            true
                          )
                     WHEN 'SUPPORT_NEEDS' THEN jsonb_set(
                            jsonb_set(
                              raw."item",
                              '{category}',
                              '"SUPPORT_NEEDS_ADL_IADL"'::jsonb,
                              true
                            ),
                            '{categoryColor}',
                            to_jsonb(adl."color"),
                            true
                          )
                     ELSE raw."item"
                   END
                   ORDER BY raw."ord"
                 ) AS "items"
            FROM (
              SELECT p2."id", p2."org_id", p2."care_plan_labels"
                FROM "patients" p2
               WHERE p2."care_plan_labels" IS NOT NULL
                 AND jsonb_typeof(p2."care_plan_labels") = 'array'
                 AND EXISTS (
                   SELECT 1
                     FROM jsonb_array_elements(p2."care_plan_labels") AS probe("item")
                    WHERE upper(COALESCE(probe."item"->>'category', 'CHECKLIST'))
                          IN ('GOALS', 'SUPPORT_NEEDS')
                 )
            ) src
            CROSS JOIN LATERAL jsonb_array_elements(src."care_plan_labels")
              WITH ORDINALITY AS raw("item", "ord")
            CROSS JOIN LATERAL (
              SELECT COALESCE(
                       (
                         SELECT sc."metadata"->>'color'
                           FROM "system_configs" sc
                          WHERE sc."org_id" = src."org_id"
                            AND sc."category" = 'CARE_PLAN_CATEGORY'
                            AND sc."deleted_at" IS NULL
                            AND sc."metadata"->>'key' = 'DESIRED_OUTCOMES_GOALS'
                          LIMIT 1
                       ),
                       '#BFDBFE'
                     ) AS "color"
            ) AS goals
            CROSS JOIN LATERAL (
              SELECT COALESCE(
                       (
                         SELECT sc."metadata"->>'color'
                           FROM "system_configs" sc
                          WHERE sc."org_id" = src."org_id"
                            AND sc."category" = 'CARE_PLAN_CATEGORY'
                            AND sc."deleted_at" IS NULL
                            AND sc."metadata"->>'key' = 'SUPPORT_NEEDS_ADL_IADL'
                          LIMIT 1
                       ),
                       '#FFD6F5'
                     ) AS "color"
            ) AS adl
           GROUP BY src."id"
        ) remapped
       WHERE p."id" = remapped."id"
    `);

    await queryRunner.query(`
      UPDATE "shift_care_plan_items" item
         SET "category" = remap."key",
             "category_color" = COALESCE(
               (
                 SELECT sc."metadata"->>'color'
                   FROM "system_configs" sc
                  WHERE sc."org_id" = client."org_id"
                    AND sc."category" = 'CARE_PLAN_CATEGORY'
                    AND sc."deleted_at" IS NULL
                    AND sc."metadata"->>'key' = remap."key"
                  LIMIT 1
               ),
               remap."fallback_color"
             )
        FROM "patients" client,
             (
               VALUES
                 ('SUPPORT_NEEDS', 'SUPPORT_NEEDS_ADL_IADL', '#FFD6F5'),
                 ('GOALS', 'DESIRED_OUTCOMES_GOALS', '#BFDBFE')
             ) AS remap("legacy_key", "key", "fallback_color")
       WHERE client."id" = item."client_id"
         AND upper(COALESCE(item."category", 'CHECKLIST')) = remap."legacy_key"
    `);

    await queryRunner.query(`
      UPDATE "system_configs"
         SET "deleted_at" = now(),
             "is_active" = false
       WHERE "category" = 'CARE_PLAN_CATEGORY'
         AND "deleted_at" IS NULL
         AND "metadata"->>'key' IN ('GOALS', 'SUPPORT_NEEDS')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Restores the categories only. Items remapped onto the tiered categories
    // cannot be told apart from items that always belonged there.
    await queryRunner.query(`
      UPDATE "system_configs"
         SET "deleted_at" = NULL,
             "is_active" = true
       WHERE "category" = 'CARE_PLAN_CATEGORY'
         AND "metadata"->>'key' IN ('GOALS', 'SUPPORT_NEEDS')
    `);
  }
}
