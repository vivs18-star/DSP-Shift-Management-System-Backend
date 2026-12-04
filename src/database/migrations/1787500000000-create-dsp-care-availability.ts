import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Frozen copy of the care availability seed catalog
 * (see modules/care-availability/care-availability.seeds.ts).
 * Each entry is [label, seedKey]; sort_order is the array index.
 */
const CARE_SEEDS: Record<string, Array<[string, string]>> = {
  CARE_EMPLOYMENT_TYPE: [
    ['Full Time', 'FULL_TIME'],
    ['Part Time', 'PART_TIME'],
  ],
  CARE_MILES: [
    ['1-5', '1_5'],
    ['6-10', '6_10'],
    ['11-15', '11_15'],
    ['Greater than 15', 'GREATER_THAN_15'],
    ['Depends', 'DEPENDS'],
  ],
  CARE_EMERGENCY_DISTANCE: [
    ['1-5', '1_5'],
    ['6-10', '6_10'],
    ['11-15', '11_15'],
    ['Greater Than 15', 'GREATER_THAN_15'],
    ['Depends', 'DEPENDS'],
  ],
  CARE_TIME_RANGE: [
    ['7am-9am', '7AM_9AM'],
    ['9am-12pm', '9AM_12PM'],
    ['12pm-3pm', '12PM_3PM'],
    ['1pm-2pm', '1PM_2PM'],
    ['3pm-6pm', '3PM_6PM'],
    ['6pm-9pm', '6PM_9PM'],
    ['Overnight', 'OVERNIGHT'],
  ],
  CARE_NOT_WILLING: [
    ['Personal hygiene', 'PERSONAL_HYGIENE'],
    ['Showering/Bathing', 'SHOWERING_BATHING'],
    ['Shopping', 'SHOPPING'],
    ['Dressing', 'DRESSING'],
    ['Toileting (Bowel/Bladder care)', 'TOILETING_BOWEL_BLADDER_CARE'],
    ['Mobility and transfers', 'MOBILITY_AND_TRANSFERS'],
    ['Housekeeping', 'HOUSEKEEPING'],
    ['Decision Making', 'DECISION_MAKING'],
    ['Laundry', 'LAUNDRY'],
    ['Meal preparation', 'MEAL_PREPARATION'],
    ['Other', 'OTHER'],
  ],
  CARE_NURSE_SKILL: [
    ['Injections', 'INJECTIONS'],
    ['Oxygen Administration', 'OXYGEN_ADMINISTRATION'],
    ['Eating/Tube feeding', 'EATING_TUBE_FEEDING'],
    ['Ostomy Care', 'OSTOMY_CARE'],
    ['Suction', 'SUCTION'],
    ['Catheter Care', 'CATHETER_CARE'],
    ['Other', 'OTHER'],
  ],
  CARE_OIS_LEVEL: [
    ['Basic', 'BASIC'],
    ['General', 'GENERAL'],
    ['Intermediate', 'INTERMEDIATE'],
    ['Advanced/Crisis', 'ADVANCED_CRISIS'],
    ['Other', 'OTHER'],
  ],
  CARE_LANGUAGE: [
    ['English', 'ENGLISH'],
    ['Spanish', 'SPANISH'],
    ['American Sign Language', 'AMERICAN_SIGN_LANGUAGE'],
    ['Russian', 'RUSSIAN'],
    ['Other', 'OTHER'],
  ],
  CARE_SPECIALIZATION: [
    ['Autism / ASD', 'AUTISM_ASD'],
    [
      'Intellectual and Developmental Disabilities',
      'INTELLECTUAL_AND_DEVELOPMENTAL_DISABILITIES',
    ],
    ['Medically Fragile', 'MEDICALLY_FRAGILE'],
    ['Behavioral Support', 'BEHAVIORAL_SUPPORT'],
    ["Dementia / Alzheimer's", 'DEMENTIA_ALZHEIMER_S'],
    ['Mobility / Wheelchair', 'MOBILITY_WHEELCHAIR'],
    ['Pediatric', 'PEDIATRIC'],
    ['Aging', 'AGING'],
    ['Mental Health', 'MENTAL_HEALTH'],
    ['Seizure Disorders', 'SEIZURE_DISORDERS'],
    ['Diabetes Care', 'DIABETES_CARE'],
    ['Hospice / End of Life', 'HOSPICE_END_OF_LIFE'],
    ['Dual Diagnosis', 'DUAL_DIAGNOSIS'],
    ['Community Inclusion', 'COMMUNITY_INCLUSION'],
    ['Communication Support', 'COMMUNICATION_SUPPORT'],
  ],
};

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export class CreateDspCareAvailability1787500000000 implements MigrationInterface {
  name = 'CreateDspCareAvailability1787500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "dsp_care_profiles" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "org_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "accepting_new_clients" boolean NOT NULL DEFAULT false,
        "emergency_shift_coverage" boolean NOT NULL DEFAULT false,
        "able_to_transport" boolean NOT NULL DEFAULT false,
        "has_own_vehicle" boolean NOT NULL DEFAULT false,
        "medication_management" boolean NOT NULL DEFAULT false,
        "medical_equipment" boolean NOT NULL DEFAULT false,
        "pbsp_support" boolean NOT NULL DEFAULT false,
        "ois_certification" boolean NOT NULL DEFAULT false,
        "about_me" text NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_dsp_care_profiles_user_id" UNIQUE ("user_id"),
        CONSTRAINT "FK_dsp_care_profiles_user"
          FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "dsp_care_selections" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "profile_id" uuid NOT NULL,
        "system_config_id" uuid NOT NULL,
        "weekday" varchar(10) NULL,
        "explanation" text NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_dsp_care_selections_profile"
          FOREIGN KEY ("profile_id") REFERENCES "dsp_care_profiles"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_dsp_care_selections_system_config"
          FOREIGN KEY ("system_config_id") REFERENCES "system_configs"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_dsp_care_selections_profile_config"
        ON "dsp_care_selections" ("profile_id", "system_config_id")
        WHERE "weekday" IS NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_dsp_care_selections_profile_config_weekday"
        ON "dsp_care_selections" ("profile_id", "system_config_id", "weekday")
        WHERE "weekday" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_dsp_care_selections_system_config"
        ON "dsp_care_selections" ("system_config_id")
    `);

    // Seed options per org. Skips any (org, category, seedKey) that already
    // has a system_configs row, soft-deleted rows included (no deleted_at filter).
    for (const [category, items] of Object.entries(CARE_SEEDS)) {
      const values = items
        .map(
          ([label, seedKey], index) =>
            `(${sqlString(label)}, ${index}, ${sqlString(seedKey)})`,
        )
        .join(',\n          ');

      await queryRunner.query(`
        INSERT INTO "system_configs"
          ("id", "org_id", "category", "label", "is_system", "is_active", "sort_order", "metadata")
        SELECT
          gen_random_uuid(),
          o."id",
          ${sqlString(category)},
          v."label",
          false,
          true,
          v."sort_order",
          jsonb_build_object('seedKey', v."seed_key")
        FROM "organizations" o
        CROSS JOIN (VALUES
          ${values}
        ) AS v("label", "sort_order", "seed_key")
        WHERE NOT EXISTS (
          SELECT 1
          FROM "system_configs" sc
          WHERE sc."org_id" = o."id"
            AND sc."category" = ${sqlString(category)}
            AND sc."metadata"->>'seedKey' = v."seed_key"
        )
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Seeded system_configs rows are intentionally kept.
    await queryRunner.query(`DROP TABLE IF EXISTS "dsp_care_selections"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "dsp_care_profiles"`);
  }
}
