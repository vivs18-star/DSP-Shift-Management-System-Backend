import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Removes duplicate legacy caregiver roles (CAREGIVER, CARE_GIVER, "Care Giver" name)
 * by reassigning users to DSP and deleting the obsolete role rows.
 * Does not rename any database columns.
 */
export class MergeLegacyCaregiverRolesIntoDsp1776000000000 implements MigrationInterface {
  name = 'MergeLegacyCaregiverRolesIntoDsp1776000000000';

  private readonly protectedSlugs = [
    'SUPERADMIN',
    'ADMIN',
    'DSP',
    'CARE_COORDINATOR',
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    const dspRows = await queryRunner.query(
      `SELECT id FROM "roles" WHERE "slug" = 'DSP' LIMIT 1`,
    );
    if (dspRows.length === 0) {
      console.log(
        '⚠️ MergeLegacyCaregiverRolesIntoDsp: DSP role not found; skipping',
      );
      return;
    }
    const dspId: string = dspRows[0].id;

    const legacyRows = await queryRunner.query(
      `
      SELECT id, slug, name
      FROM "roles"
      WHERE "id" != $1
        AND (
          "slug" IN ('CAREGIVER', 'CARE_GIVER')
          OR (
            LOWER(TRIM("name")) IN ('care giver', 'caregiver')
            AND "slug" NOT IN ('SUPERADMIN', 'ADMIN', 'DSP', 'CARE_COORDINATOR')
          )
        )
      `,
      [dspId],
    );

    for (const row of legacyRows as {
      id: string;
      slug: string;
      name: string;
    }[]) {
      if (this.protectedSlugs.includes((row.slug || '').toUpperCase())) {
        continue;
      }

      await queryRunner.query(
        `UPDATE "users" SET "role_id" = $1 WHERE "role_id" = $2`,
        [dspId, row.id],
      );

      await queryRunner.query(`DELETE FROM "roles" WHERE "id" = $1`, [row.id]);

      console.log(
        `✅ Merged legacy role "${row.slug}" (${row.name}) into DSP and removed row`,
      );
    }

    if (legacyRows.length === 0) {
      console.log(
        'ℹ️ MergeLegacyCaregiverRolesIntoDsp: no legacy caregiver roles found',
      );
    }
  }

  public async down(): Promise<void> {
    // Cannot restore merged role rows without backup; no-op.
  }
}
