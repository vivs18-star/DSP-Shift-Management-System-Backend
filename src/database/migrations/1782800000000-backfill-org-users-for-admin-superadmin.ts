import { MigrationInterface, QueryRunner } from 'typeorm';

export class BackfillOrgUsersForAdminSuperadmin1782800000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO org_users (user_id, org_id)
      SELECT u.id, o.id
      FROM users u
      CROSS JOIN organizations o
      INNER JOIN roles r ON r.id = u.role_id
      LEFT JOIN org_users ou ON ou.user_id = u.id AND ou.org_id = o.id
      WHERE r.slug IN ('SUPERADMIN', 'ADMIN')
        AND o.name = 'Default Organization'
        AND ou.user_id IS NULL
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // No-op: removing org_users rows retroactively could break existing chat threads
  }
}
