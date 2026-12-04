import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * DSPs communicate with staff through support tickets (Conversation +
 * attachments), reached via Help Chat / notification deep links — not sidebar.
 */
export class RestoreDspSupportTicketsAccess1785910000000 implements MigrationInterface {
  name = 'RestoreDspSupportTicketsAccess1785910000000';

  private readonly module = 'SUPPORT_TICKETS';
  private readonly roleSlug = 'DSP';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "role_permissions" rp
       SET "can_view" = true, "can_create" = true,
           "can_edit" = false, "can_delete" = false
       FROM "roles" r
       WHERE rp."role_id" = r.id
         AND r.slug = $1
         AND rp."module" = $2`,
      [this.roleSlug, this.module],
    );

    console.log(
      '✅ Restored SUPPORT_TICKETS view/create for DSP (ticket Conversation)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "role_permissions" rp
       SET "can_view" = false, "can_create" = false,
           "can_edit" = false, "can_delete" = false
       FROM "roles" r
       WHERE rp."role_id" = r.id
         AND r.slug = $1
         AND rp."module" = $2`,
      [this.roleSlug, this.module],
    );

    console.log('✅ Revoked SUPPORT_TICKETS access from DSP');
  }
}
