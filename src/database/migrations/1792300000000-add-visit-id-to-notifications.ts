import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVisitIdToNotifications1792300000000 implements MigrationInterface {
  name = 'AddVisitIdToNotifications1792300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "notifications"
      ADD COLUMN IF NOT EXISTS "visit_id" uuid NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_notifications_user_visit_event_created"
      ON "notifications" ("user_id", "visit_id", "event_type", "created_at")
      WHERE "visit_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_notifications_user_visit_event_created"
    `);
    await queryRunner.query(`
      ALTER TABLE "notifications"
      DROP COLUMN IF EXISTS "visit_id"
    `);
  }
}
