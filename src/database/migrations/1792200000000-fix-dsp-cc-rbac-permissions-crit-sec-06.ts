import { MigrationInterface, QueryRunner } from 'typeorm';

type Perm = {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
};

/**
 * CRIT-SEC-06: DSP and Care Coordinator no longer bypass PermissionsGuard.
 * Reseed matrix rows so legitimate routes keep working; revoke billing/scheduling abuse paths.
 */
export class FixDspCcRbacPermissionsCritSec061792200000000 implements MigrationInterface {
  name = 'FixDspCcRbacPermissionsCritSec061792200000000';

  /** Keep in sync with RbacModule enum. */
  private readonly modules = [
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
    'AI_ANALYTICS',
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
    'RELEASE_UPDATES',
    'TRAINING_HUB',
  ];

  private readonly deny: Perm = {
    canView: false,
    canCreate: false,
    canEdit: false,
    canDelete: false,
  };

  private readonly full: Perm = {
    canView: true,
    canCreate: true,
    canEdit: true,
    canDelete: true,
  };

  private dspDefaults(module: string): Perm {
    switch (module) {
      case 'WORK':
      case 'FORMS':
      case 'EVENTS':
        return this.full;
      case 'MESSAGES':
      case 'SUPPORT_TICKETS':
        return {
          canView: true,
          canCreate: true,
          canEdit: false,
          canDelete: false,
        };
      case 'ACTION_CENTER':
        return {
          canView: true,
          canCreate: false,
          canEdit: true,
          canDelete: false,
        };
      case 'TRAINING_HUB':
      case 'SHIFT_SCHEDULING':
      case 'DASHBOARD':
      case 'ANNOUNCEMENTS':
        return {
          canView: true,
          canCreate: false,
          canEdit: false,
          canDelete: false,
        };
      case 'DSP_AVAILABILITY':
        return {
          canView: true,
          canCreate: true,
          canEdit: false,
          canDelete: false,
        };
      case 'FILES':
        return {
          canView: true,
          canCreate: true,
          canEdit: false,
          canDelete: false,
        };
      case 'CLIENTS':
        // Clock-in client picker is GET /patient?optionsOnly=true (CLIENTS canView).
        // The service still limits a DSP to assigned clients. No create/edit/delete.
        return {
          canView: true,
          canCreate: false,
          canEdit: false,
          canDelete: false,
        };
      default:
        return this.deny;
    }
  }

  private careCoordinatorDefaults(module: string): Perm {
    if (module === 'BILLING' || module === 'ROLES_PERMISSIONS') {
      return this.deny;
    }

    switch (module) {
      case 'DASHBOARD':
      case 'CLIENTS':
      case 'CLIENT_HOURS':
      case 'CARE_COORDINATORS':
      case 'DSP_MANAGEMENT':
      case 'USERS':
      case 'GROUPS':
      case 'WORK':
      case 'MESSAGES':
      case 'ALERTS':
      case 'EMAIL_ALERTS':
      case 'FILES':
      case 'WORKFLOWS':
      case 'REPORTS':
      case 'SETTINGS':
      case 'FORM_BUILDER':
      case 'FORMS':
      case 'ACTION_CENTER':
      case 'CERTIFICATIONS_LICENSES':
      case 'CONTINUING_EDUCATION':
      case 'SHIFT_SCHEDULING':
      case 'DSP_AVAILABILITY':
      case 'BLACKOUT_TIMES':
      case 'AI_ASSIST':
      case 'SUPPORT_TICKETS':
      case 'ANNOUNCEMENTS':
      case 'EVENTS':
      case 'TRAINING_HUB':
      case 'RELEASE_UPDATES':
        return this.full;
      case 'AUDIT_LOGS':
        return {
          canView: true,
          canCreate: false,
          canEdit: false,
          canDelete: false,
        };
      default:
        return this.deny;
    }
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const roles: Array<{ id: string; slug: string }> = await queryRunner.query(
      `SELECT id, slug FROM "roles" WHERE slug IN ('DSP', 'CARE_COORDINATOR')`,
    );

    for (const role of roles) {
      const getDefaults =
        role.slug === 'DSP'
          ? this.dspDefaults.bind(this)
          : this.careCoordinatorDefaults.bind(this);

      for (const mod of this.modules) {
        const perm = getDefaults(mod);
        const existing: Array<{ id: string }> = await queryRunner.query(
          `SELECT id FROM "role_permissions" WHERE "role_id" = $1 AND "module" = $2`,
          [role.id, mod],
        );

        if (existing.length > 0) {
          await queryRunner.query(
            `UPDATE "role_permissions"
             SET "can_view" = $3, "can_create" = $4, "can_edit" = $5, "can_delete" = $6, "updated_at" = now()
             WHERE "role_id" = $1 AND "module" = $2`,
            [
              role.id,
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
              role.id,
              mod,
              perm.canView,
              perm.canCreate,
              perm.canEdit,
              perm.canDelete,
            ],
          );
        }
      }
    }

    console.log(
      '✅ Reseeded DSP/Care Coordinator RBAC permissions (CRIT-SEC-06)',
    );
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  public async down(_queryRunner: QueryRunner): Promise<void> {
    console.log(
      'ℹ️ Skipped revert — re-run GrantDspCcFullRbacPermissions1781700000000 policy manually if needed',
    );
  }
}
