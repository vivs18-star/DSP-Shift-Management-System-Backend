import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateRolesToDSPAndCareCoordinator1770893911146 implements MigrationInterface {
  name = 'UpdateRolesToDSPAndCareCoordinator1770893911146';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Handle CAREGIVER -> DSP
    const dspRole = await queryRunner.query(
      `SELECT id FROM "roles" WHERE "slug" = 'DSP' LIMIT 1`,
    );
    const caregiverRole = await queryRunner.query(
      `SELECT id FROM "roles" WHERE "slug" = 'CAREGIVER' LIMIT 1`,
    );

    if (caregiverRole.length > 0) {
      if (dspRole.length > 0) {
        // Both exist, move users from CAREGIVER to DSP and delete CAREGIVER
        await queryRunner.query(
          `UPDATE "users" SET "role_id" = $1 WHERE "role_id" = $2`,
          [dspRole[0].id, caregiverRole[0].id],
        );
        await queryRunner.query(`DELETE FROM "roles" WHERE "id" = $1`, [
          caregiverRole[0].id,
        ]);
        console.log(
          '✅ Moved users from CAREGIVER to existing DSP role and deleted CAREGIVER',
        );
      } else {
        // Just rename CAREGIVER to DSP
        await queryRunner.query(
          `UPDATE "roles" SET "slug" = 'DSP', "name" = 'DSP' WHERE "slug" = 'CAREGIVER'`,
        );
        console.log('✅ Renamed role CAREGIVER to DSP');
      }
    } else {
      console.log('ℹ️ CAREGIVER role not found, skipping update to DSP');
    }

    // 2. Handle SUPERVISOR -> CARE_COORDINATOR
    const ccRole = await queryRunner.query(
      `SELECT id FROM "roles" WHERE "slug" = 'CARE_COORDINATOR' LIMIT 1`,
    );
    const supervisorRole = await queryRunner.query(
      `SELECT id FROM "roles" WHERE "slug" = 'SUPERVISOR' LIMIT 1`,
    );

    if (supervisorRole.length > 0) {
      if (ccRole.length > 0) {
        // Both exist, move users and delete old role
        await queryRunner.query(
          `UPDATE "users" SET "role_id" = $1 WHERE "role_id" = $2`,
          [ccRole[0].id, supervisorRole[0].id],
        );
        await queryRunner.query(`DELETE FROM "roles" WHERE "id" = $1`, [
          supervisorRole[0].id,
        ]);
        console.log(
          '✅ Moved users from SUPERVISOR to existing CARE_COORDINATOR role and deleted SUPERVISOR',
        );
      } else {
        // Just rename
        await queryRunner.query(
          `UPDATE "roles" SET "slug" = 'CARE_COORDINATOR', "name" = 'Care Coordinator' WHERE "slug" = 'SUPERVISOR'`,
        );
        console.log('✅ Renamed role SUPERVISOR to CARE_COORDINATOR');
      }
    } else {
      console.log(
        'ℹ️ SUPERVISOR role not found, skipping update to CARE_COORDINATOR',
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert logic is best-effort. Reversing a merge is complex without a full backup.
    // We will just try to rename back if they exist.
    await queryRunner.query(
      `UPDATE "roles" SET "slug" = 'CAREGIVER', "name" = 'Caregiver' WHERE "slug" = 'DSP' AND NOT EXISTS (SELECT 1 FROM "roles" WHERE "slug" = 'CAREGIVER')`,
    );
    await queryRunner.query(
      `UPDATE "roles" SET "slug" = 'SUPERVISOR', "name" = 'Supervisor' WHERE "slug" = 'CARE_COORDINATOR' AND NOT EXISTS (SELECT 1 FROM "roles" WHERE "slug" = 'SUPERVISOR')`,
    );
    console.log('✅ Best-effort revert of roles to original names');
  }
}
