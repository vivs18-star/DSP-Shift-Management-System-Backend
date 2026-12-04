import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReleaseUpdatesRbacPermissions1787200000002 implements MigrationInterface {
  name = 'AddReleaseUpdatesRbacPermissions1787200000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const roles = await queryRunner.query(
      `SELECT "id" FROM "roles" WHERE "slug" IN ('SUPERADMIN', 'ADMIN')`,
    );

    for (const role of roles) {
      await queryRunner.query(
        `INSERT INTO "role_permissions"
          ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
         VALUES ($1, 'RELEASE_UPDATES', true, true, true, false)
         ON CONFLICT ("role_id", "module") DO UPDATE SET
           "can_view" = true,
           "can_create" = true,
           "can_edit" = true`,
        [role.id],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "role_permissions" WHERE "module" = 'RELEASE_UPDATES'`,
    );
  }
}
