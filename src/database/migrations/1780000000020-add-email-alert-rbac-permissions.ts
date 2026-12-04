import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEmailAlertRbacPermissions1780000000014 implements MigrationInterface {
  name = 'AddEmailAlertRbacPermissions1780000000014';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const roles = await queryRunner.query(
      `SELECT id, slug FROM "roles" WHERE slug IN ('SUPERADMIN', 'ADMIN')`,
    );

    for (const role of roles) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM "role_permissions" WHERE "role_id" = $1 AND "module" = $2`,
        [role.id, 'EMAIL_ALERTS'],
      );
      if (exists.length > 0) continue;

      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
         VALUES ($1, $2, true, true, true, true)`,
        [role.id, 'EMAIL_ALERTS'],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "role_permissions" WHERE "module" = 'EMAIL_ALERTS'`,
    );
  }
}
