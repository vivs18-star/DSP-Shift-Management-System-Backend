import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Family users need canView on SUPPORT_TICKETS to access the Reported Issues module
 * in the Family portal (view-only list of their own submissions).
 */
export class GrantFamilySupportTicketsView1786700000000 implements MigrationInterface {
  name = 'GrantFamilySupportTicketsView1786700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "role_permissions"
       SET "can_view" = true, "updated_at" = now()
       WHERE "role_id" = (SELECT id FROM "roles" WHERE "slug" = 'FAMILY' LIMIT 1)
         AND "module" = 'SUPPORT_TICKETS'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "role_permissions"
       SET "can_view" = false, "updated_at" = now()
       WHERE "role_id" = (SELECT id FROM "roles" WHERE "slug" = 'FAMILY' LIMIT 1)
         AND "module" = 'SUPPORT_TICKETS'`,
    );
  }
}
