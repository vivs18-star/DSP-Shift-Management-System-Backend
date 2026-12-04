import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Responsible Party uses the Family permission matrix.
 * Copies every current Family module flag, including later grants such as
 * SUPPORT_TICKETS view, and locks the role as a system role.
 */
export class AlignResponsiblePartyWithFamilyPermissions1791700000000 implements MigrationInterface {
  name = 'AlignResponsiblePartyWithFamilyPermissions1791700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "roles"
       SET "is_system" = true, "category" = 'SYSTEM'
       WHERE "slug" = 'RESPONSIBLE_PARTY'`,
    );

    await queryRunner.query(
      `UPDATE "role_permissions" AS target_perm
       SET "can_view" = source_perm."can_view",
           "can_create" = source_perm."can_create",
           "can_edit" = source_perm."can_edit",
           "can_delete" = source_perm."can_delete",
           "updated_at" = now()
       FROM "role_permissions" AS source_perm
       INNER JOIN "roles" AS family_role
         ON family_role."id" = source_perm."role_id"
        AND family_role."slug" = 'FAMILY'
       INNER JOIN "roles" AS responsible_role
         ON responsible_role."slug" = 'RESPONSIBLE_PARTY'
       WHERE target_perm."role_id" = responsible_role."id"
         AND target_perm."module" = source_perm."module"`,
    );

    await queryRunner.query(
      `INSERT INTO "role_permissions"
         ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete", "created_at", "updated_at")
       SELECT responsible_role."id",
              source_perm."module",
              source_perm."can_view",
              source_perm."can_create",
              source_perm."can_edit",
              source_perm."can_delete",
              now(),
              now()
       FROM "role_permissions" AS source_perm
       INNER JOIN "roles" AS family_role
         ON family_role."id" = source_perm."role_id"
        AND family_role."slug" = 'FAMILY'
       INNER JOIN "roles" AS responsible_role
         ON responsible_role."slug" = 'RESPONSIBLE_PARTY'
       WHERE NOT EXISTS (
         SELECT 1
         FROM "role_permissions" AS existing
         WHERE existing."role_id" = responsible_role."id"
           AND existing."module" = source_perm."module"
       )`,
    );

    await queryRunner.query(
      `UPDATE "role_permissions" AS target_perm
       SET "can_view" = false,
           "can_create" = false,
           "can_edit" = false,
           "can_delete" = false,
           "updated_at" = now()
       FROM "roles" AS responsible_role
       WHERE target_perm."role_id" = responsible_role."id"
         AND responsible_role."slug" = 'RESPONSIBLE_PARTY'
         AND target_perm."module" NOT IN (
           SELECT source_perm."module"
           FROM "role_permissions" AS source_perm
           INNER JOIN "roles" AS family_role
             ON family_role."id" = source_perm."role_id"
            AND family_role."slug" = 'FAMILY'
         )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "role_permissions"
       WHERE "role_id" = (
         SELECT "id" FROM "roles" WHERE "slug" = 'RESPONSIBLE_PARTY' LIMIT 1
       )`,
    );
  }
}
