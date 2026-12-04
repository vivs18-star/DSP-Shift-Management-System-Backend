import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRbacPermissions1775800000001 implements MigrationInterface {
  name = 'AddRbacPermissions1775800000001';

  // All RBAC modules
  private modules = [
    'DASHBOARD',
    'CLIENTS',
    'DSP_MANAGEMENT',
    'USERS',
    'GROUPS',
    'WORK',
    'MESSAGES',
    'ALERTS',
    'FILES',
    'WORKFLOWS',
    'REPORTS',
    'AUDIT_LOGS',
    'SETTINGS',
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Add is_system column to roles (if not exists)
    const colExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'roles' AND column_name = 'is_system'`,
    );
    if (colExists.length === 0) {
      await queryRunner.query(
        `ALTER TABLE "roles" ADD COLUMN "is_system" boolean NOT NULL DEFAULT false`,
      );
      console.log('✅ Added is_system column to roles');
    }

    // 2. Mark system roles
    const systemSlugs = ['SUPERADMIN', 'ADMIN', 'DSP', 'CARE_COORDINATOR'];
    for (const slug of systemSlugs) {
      await queryRunner.query(
        `UPDATE "roles" SET "is_system" = true WHERE "slug" = $1`,
        [slug],
      );
    }
    console.log('✅ Marked system roles');

    // 3. Create role_permissions table (if not exists)
    const tableExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'role_permissions'`,
    );
    if (tableExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "role_permissions" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "role_id" uuid NOT NULL,
          "module" character varying(50) NOT NULL,
          "can_view" boolean NOT NULL DEFAULT false,
          "can_create" boolean NOT NULL DEFAULT false,
          "can_edit" boolean NOT NULL DEFAULT false,
          "can_delete" boolean NOT NULL DEFAULT false,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
          CONSTRAINT "PK_role_permissions" PRIMARY KEY ("id"),
          CONSTRAINT "UQ_role_permissions_role_module" UNIQUE ("role_id", "module"),
          CONSTRAINT "FK_role_permissions_role" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE
        )
      `);
      console.log('✅ Created role_permissions table');
    }

    // 4. Seed default permissions for system roles
    const roles = await queryRunner.query(
      `SELECT id, slug FROM "roles" WHERE slug IN ('SUPERADMIN', 'ADMIN', 'DSP')`,
    );

    for (const role of roles) {
      for (const mod of this.modules) {
        // Check if permission already exists
        const exists = await queryRunner.query(
          `SELECT 1 FROM "role_permissions" WHERE "role_id" = $1 AND "module" = $2`,
          [role.id, mod],
        );
        if (exists.length > 0) continue;

        let canView = false,
          canCreate = false,
          canEdit = false,
          canDelete = false;

        if (role.slug === 'SUPERADMIN') {
          // SuperAdmin gets everything
          canView = canCreate = canEdit = canDelete = true;
        } else if (role.slug === 'ADMIN') {
          // Admin gets full access by default (can be changed later)
          canView = canCreate = canEdit = canDelete = true;
        } else if (role.slug === 'DSP') {
          // DSP gets limited defaults
          if (['DASHBOARD', 'CLIENTS', 'WORK'].includes(mod)) {
            canView = true;
          }
          if (mod === 'WORK') {
            canCreate = true;
            canEdit = true;
          }
        }

        await queryRunner.query(
          `INSERT INTO "role_permissions" ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [role.id, mod, canView, canCreate, canEdit, canDelete],
        );
      }
    }
    console.log('✅ Seeded default role permissions');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const tableExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'role_permissions'`,
    );
    if (tableExists.length > 0) {
      await queryRunner.query(`DROP TABLE "role_permissions"`);
    }

    const colExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'roles' AND column_name = 'is_system'`,
    );
    if (colExists.length > 0) {
      await queryRunner.query(`ALTER TABLE "roles" DROP COLUMN "is_system"`);
    }

    console.log('✅ Reverted RBAC migration');
  }
}
