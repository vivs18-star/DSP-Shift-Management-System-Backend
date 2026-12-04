import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * DSP and Care Coordinator can view/create their own tickets (API scopes to
 * "own" when canEdit is false). Staff retain full edit/delete from the prior seed.
 */
export class GrantDspCcSupportTicketsAccess1785500000000 implements MigrationInterface {
  name = 'GrantDspCcSupportTicketsAccess1785500000000';

  private readonly module = 'SUPPORT_TICKETS';
  private readonly roleSlugs = ['DSP', 'CARE_COORDINATOR'];

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const slug of this.roleSlugs) {
      const roles: Array<{ id: string }> = await queryRunner.query(
        `SELECT id FROM "roles" WHERE slug = $1`,
        [slug],
      );

      for (const role of roles) {
        const existing: Array<{ id: string }> = await queryRunner.query(
          `SELECT id FROM "role_permissions"
           WHERE "role_id" = $1 AND "module" = $2`,
          [role.id, this.module],
        );

        if (existing.length > 0) {
          await queryRunner.query(
            `UPDATE "role_permissions"
             SET "can_view" = true, "can_create" = true,
                 "can_edit" = false, "can_delete" = false
             WHERE "role_id" = $1 AND "module" = $2`,
            [role.id, this.module],
          );
        } else {
          await queryRunner.query(
            `INSERT INTO "role_permissions"
              ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
             VALUES ($1, $2, true, true, false, false)`,
            [role.id, this.module],
          );
        }
      }
    }

    console.log(
      '✅ Granted SUPPORT_TICKETS view/create to DSP and Care Coordinator',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const slug of this.roleSlugs) {
      await queryRunner.query(
        `UPDATE "role_permissions" rp
         SET "can_view" = false, "can_create" = false,
             "can_edit" = false, "can_delete" = false
         FROM "roles" r
         WHERE rp."role_id" = r.id
           AND r.slug = $1
           AND rp."module" = $2`,
        [slug, this.module],
      );
    }

    console.log('✅ Reverted DSP/CC SUPPORT_TICKETS access');
  }
}
