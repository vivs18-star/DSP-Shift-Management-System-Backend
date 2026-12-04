import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFormsRbacPermissions1782100000000 implements MigrationInterface {
  name = 'AddFormsRbacPermissions1782100000000';

  private readonly module = 'FORMS';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const roles = await queryRunner.query(`SELECT id, slug FROM "roles"`);

    for (const role of roles) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM "role_permissions" WHERE "role_id" = $1 AND "module" = $2`,
        [role.id, this.module],
      );
      if (exists.length > 0) continue;

      let canView = false;
      let canCreate = false;
      let canEdit = false;
      let canDelete = false;

      if (role.slug === 'SUPERADMIN' || role.slug === 'ADMIN') {
        canView = canCreate = canEdit = canDelete = true;
      } else if (role.slug === 'DSP' || role.slug === 'CARE_COORDINATOR') {
        canView = canCreate = canEdit = canDelete = true;
      }

      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [role.id, this.module, canView, canCreate, canEdit, canDelete],
      );
    }

    console.log('✅ Seeded FORMS RBAC permissions');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "role_permissions" WHERE "module" = $1`,
      [this.module],
    );
    console.log('✅ Reverted FORMS RBAC permissions migration');
  }
}
