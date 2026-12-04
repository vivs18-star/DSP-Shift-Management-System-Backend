import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSupportTicketsRbacPermissions1785300000001 implements MigrationInterface {
  name = 'AddSupportTicketsRbacPermissions1785300000001';

  private readonly newModules = ['SUPPORT_TICKETS'];

  public async up(queryRunner: QueryRunner): Promise<void> {
    const roles = await queryRunner.query(`SELECT id, slug FROM "roles"`);

    for (const role of roles) {
      for (const mod of this.newModules) {
        const exists = await queryRunner.query(
          `SELECT 1 FROM "role_permissions" WHERE "role_id" = $1 AND "module" = $2`,
          [role.id, mod],
        );
        if (exists.length > 0) continue;

        let canView = false;
        let canCreate = false;
        let canEdit = false;
        let canDelete = false;

        if (role.slug === 'SUPERADMIN' || role.slug === 'ADMIN') {
          canView = canCreate = canEdit = canDelete = true;
        }

        await queryRunner.query(
          `INSERT INTO "role_permissions" ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [role.id, mod, canView, canCreate, canEdit, canDelete],
        );
      }
    }

    console.log('✅ Seeded SUPPORT_TICKETS RBAC permissions');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const mod of this.newModules) {
      await queryRunner.query(
        `DELETE FROM "role_permissions" WHERE "module" = $1`,
        [mod],
      );
    }

    console.log('✅ Reverted SUPPORT_TICKETS RBAC permissions migration');
  }
}
