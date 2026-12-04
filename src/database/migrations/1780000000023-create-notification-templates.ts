import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateNotificationTemplates1780000000015 implements MigrationInterface {
  name = 'CreateNotificationTemplates1780000000015';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "notification_templates" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "name" character varying(150) NOT NULL,
        "channel" character varying(30) NOT NULL,
        "subject" character varying(200),
        "body" text NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_notification_templates" PRIMARY KEY ("id"),
        CONSTRAINT "FK_notification_templates_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_notification_templates_org_channel_active" ON "notification_templates" ("org_id", "channel", "is_active")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_notification_templates_org_channel_active"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "notification_templates"`);
  }
}
