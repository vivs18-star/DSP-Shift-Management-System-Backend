import { MigrationInterface, QueryRunner } from 'typeorm';

export class GrantDspCcFullRbacPermissions1781700000000 implements MigrationInterface {
  name = 'GrantDspCcFullRbacPermissions1781700000000';

  /** Keep in sync with RbacModule enum — DSP/CC always receive full access. */
  private modules = [
    'DASHBOARD',
    'CLIENTS',
    'CLIENT_HOURS',
    'CARE_COORDINATORS',
    'DSP_MANAGEMENT',
    'USERS',
    'GROUPS',
    'WORK',
    'MESSAGES',
    'ALERTS',
    'EMAIL_ALERTS',
    'FILES',
    'WORKFLOWS',
    'REPORTS',
    'AUDIT_LOGS',
    'SETTINGS',
    'ROLES_PERMISSIONS',
    'FORM_BUILDER',
    'FORMS',
    'BILLING',
    'ACTION_CENTER',
    'CERTIFICATIONS_LICENSES',
    'CONTINUING_EDUCATION',
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    const roles = await queryRunner.query(
      `SELECT id, slug FROM "roles" WHERE slug IN ('DSP', 'CARE_COORDINATOR')`,
    );

    for (const role of roles) {
      for (const mod of this.modules) {
        const existing = await queryRunner.query(
          `SELECT id FROM "role_permissions" WHERE "role_id" = $1 AND "module" = $2`,
          [role.id, mod],
        );

        if (existing.length > 0) {
          await queryRunner.query(
            `UPDATE "role_permissions"
             SET "can_view" = true, "can_create" = true, "can_edit" = true, "can_delete" = true, "updated_at" = now()
             WHERE "role_id" = $1 AND "module" = $2`,
            [role.id, mod],
          );
        } else {
          await queryRunner.query(
            `INSERT INTO "role_permissions" ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
             VALUES ($1, $2, true, true, true, true)`,
            [role.id, mod],
          );
        }
      }
    }

    console.log(
      '✅ Granted full RBAC permissions to DSP and Care Coordinator roles',
    );
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Intentionally no-op: DSP/CC permissions are policy-fixed.
    console.log('ℹ️ Skipped revert — DSP/CC full permissions are policy-fixed');
  }
}
