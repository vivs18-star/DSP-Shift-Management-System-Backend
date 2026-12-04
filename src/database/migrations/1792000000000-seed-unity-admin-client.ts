import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One system "Unity Admin" client per organization, assigned to every DSP.
 * DSP clock-in options only include assigned clients, so the button cannot
 * find this client unless caregiver_patient rows exist.
 */
export class SeedUnityAdminClient1792000000000 implements MigrationInterface {
  name = 'SeedUnityAdminClient1792000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO patients (
        id,
        org_id,
        first_name,
        last_name,
        address,
        phone,
        status,
        available_hours,
        monthly_hours_allocation,
        created_at,
        updated_at
      )
      SELECT
        gen_random_uuid(),
        o.id,
        'Unity',
        'Admin',
        'Unity Administrative Office',
        'N/A',
        'ACTIVE',
        0,
        0,
        NOW(),
        NOW()
      FROM organizations o
      WHERE NOT EXISTS (
        SELECT 1
        FROM patients p
        WHERE p.org_id = o.id
          AND p.deleted_at IS NULL
          AND LOWER(TRIM(CONCAT_WS(' ', p.first_name, p.last_name))) LIKE '%unity admin%'
      )
    `);

    await queryRunner.query(`
      INSERT INTO caregiver_patient (
        id,
        patient_id,
        user_id,
        lives_with_client,
        created_at
      )
      SELECT
        gen_random_uuid(),
        p.id,
        u.id,
        false,
        NOW()
      FROM patients p
      INNER JOIN org_users ou ON ou.org_id = p.org_id
      INNER JOIN users u ON u.id = ou.user_id AND u.deleted_at IS NULL
      INNER JOIN roles r ON r.id = u.role_id AND r.slug = 'DSP'
      WHERE p.deleted_at IS NULL
        AND LOWER(TRIM(CONCAT_WS(' ', p.first_name, p.last_name))) LIKE '%unity admin%'
        AND NOT EXISTS (
          SELECT 1
          FROM caregiver_patient cp
          WHERE cp.patient_id = p.id
            AND cp.user_id = u.id
            AND cp.deleted_at IS NULL
        )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM caregiver_patient cp
      USING patients p
      WHERE cp.patient_id = p.id
        AND p.deleted_at IS NULL
        AND LOWER(TRIM(CONCAT_WS(' ', p.first_name, p.last_name))) LIKE '%unity admin%'
        AND NOT EXISTS (
          SELECT 1 FROM visits v WHERE v.patient_id = p.id
        )
    `);

    await queryRunner.query(`
      DELETE FROM patients p
      WHERE p.deleted_at IS NULL
        AND LOWER(TRIM(CONCAT_WS(' ', p.first_name, p.last_name))) LIKE '%unity admin%'
        AND NOT EXISTS (
          SELECT 1 FROM visits v WHERE v.patient_id = p.id
        )
    `);
  }
}
