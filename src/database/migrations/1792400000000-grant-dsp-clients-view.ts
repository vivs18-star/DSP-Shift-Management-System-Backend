import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CRIT-SEC-06 denied CLIENTS for DSP. Clock-in loads assigned clients with
 * GET /patient?optionsOnly=true, which requires CLIENTS canView. View only —
 * create/edit/delete stay off, and the service still filters to assignments.
 */
export class GrantDspClientsView1792400000000 implements MigrationInterface {
  name = 'GrantDspClientsView1792400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "role_permissions" rp
       SET "can_view" = true,
           "can_create" = false,
           "can_edit" = false,
           "can_delete" = false,
           "updated_at" = now()
       FROM "roles" r
       WHERE rp."role_id" = r.id
         AND r.slug = 'DSP'
         AND rp."module" = 'CLIENTS'`,
    );

    await queryRunner.query(
      `INSERT INTO "role_permissions"
         ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
       SELECT r.id, 'CLIENTS', true, false, false, false
       FROM "roles" r
       WHERE r.slug = 'DSP'
         AND NOT EXISTS (
           SELECT 1 FROM "role_permissions" rp
           WHERE rp."role_id" = r.id AND rp."module" = 'CLIENTS'
         )`,
    );

    console.log('✅ Granted DSP CLIENTS canView for clock-in client list');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "role_permissions" rp
       SET "can_view" = false,
           "can_create" = false,
           "can_edit" = false,
           "can_delete" = false,
           "updated_at" = now()
       FROM "roles" r
       WHERE rp."role_id" = r.id
         AND r.slug = 'DSP'
         AND rp."module" = 'CLIENTS'`,
    );
  }
}
