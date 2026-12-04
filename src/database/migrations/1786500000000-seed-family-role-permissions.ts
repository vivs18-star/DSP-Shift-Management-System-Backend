import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Family portal RBAC defaults — all modules seeded (like SuperAdmin), with only:
 * - WORK: view (current/previous shift notes, no edit)
 * - MESSAGES: view + create (chat)
 * - SUPPORT_TICKETS: create (report an issue / submit a note)
 * Everything else disabled.
 */
export class SeedFamilyRolePermissions1786500000000 implements MigrationInterface {
  name = 'SeedFamilyRolePermissions1786500000000';

  /** Keep in sync with RbacModule enum. */
  private modules = [
    'DASHBOARD',
    'CLIENTS',
    'CLIENT_HOURS',
    'CARE_COORDINATORS',
    'DSP_MANAGEMENT',
    'CERTIFICATIONS_LICENSES',
    'CONTINUING_EDUCATION',
    'USERS',
    'GROUPS',
    'WORK',
    'SHIFT_SCHEDULING',
    'DSP_AVAILABILITY',
    'BLACKOUT_TIMES',
    'ACTION_CENTER',
    'AI_ASSIST',
    'SUPPORT_TICKETS',
    'MESSAGES',
    'ALERTS',
    'EMAIL_ALERTS',
    'FILES',
    'WORKFLOWS',
    'FORMS',
    'FORM_BUILDER',
    'REPORTS',
    'BILLING',
    'AUDIT_LOGS',
    'ANNOUNCEMENTS',
    'EVENTS',
    'SETTINGS',
    'ROLES_PERMISSIONS',
  ];

  private getDefaults(module: string): {
    canView: boolean;
    canCreate: boolean;
    canEdit: boolean;
    canDelete: boolean;
  } {
    switch (module) {
      case 'WORK':
        return {
          canView: true,
          canCreate: false,
          canEdit: false,
          canDelete: false,
        };
      case 'MESSAGES':
        return {
          canView: true,
          canCreate: true,
          canEdit: false,
          canDelete: false,
        };
      case 'SUPPORT_TICKETS':
        return {
          canView: false,
          canCreate: true,
          canEdit: false,
          canDelete: false,
        };
      default:
        return {
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
        };
    }
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const roles = await queryRunner.query(
      `SELECT id FROM "roles" WHERE "slug" = 'FAMILY' LIMIT 1`,
    );
    if (!roles.length) return;

    const roleId = roles[0].id as string;

    for (const mod of this.modules) {
      const perm = this.getDefaults(mod);
      const existing = await queryRunner.query(
        `SELECT id FROM "role_permissions" WHERE "role_id" = $1 AND "module" = $2`,
        [roleId, mod],
      );

      if (existing.length > 0) {
        await queryRunner.query(
          `UPDATE "role_permissions"
           SET "can_view" = $3, "can_create" = $4, "can_edit" = $5, "can_delete" = $6, "updated_at" = now()
           WHERE "role_id" = $1 AND "module" = $2`,
          [
            roleId,
            mod,
            perm.canView,
            perm.canCreate,
            perm.canEdit,
            perm.canDelete,
          ],
        );
      } else {
        await queryRunner.query(
          `INSERT INTO "role_permissions"
            ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            roleId,
            mod,
            perm.canView,
            perm.canCreate,
            perm.canEdit,
            perm.canDelete,
          ],
        );
      }
    }

    // Disable any legacy/extra rows outside the canonical module list.
    await queryRunner.query(
      `UPDATE "role_permissions"
       SET "can_view" = false, "can_create" = false, "can_edit" = false, "can_delete" = false, "updated_at" = now()
       WHERE "role_id" = $1
         AND "module" NOT IN (${this.modules.map((_, i) => `$${i + 2}`).join(', ')})`,
      [roleId, ...this.modules],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const roles = await queryRunner.query(
      `SELECT id FROM "roles" WHERE "slug" = 'FAMILY' LIMIT 1`,
    );
    if (!roles.length) return;

    await queryRunner.query(
      `DELETE FROM "role_permissions" WHERE "role_id" = $1`,
      [roles[0].id],
    );
  }
}
