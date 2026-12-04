import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateNotificationTemplateAvailability1780000000016 implements MigrationInterface {
  name = 'CreateNotificationTemplateAvailability1780000000016';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "notification_template_availability" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "module" character varying(50) NOT NULL,
        "section" character varying(100) NOT NULL,
        "field" character varying(100) NOT NULL,
        "template_ids" uuid[] NOT NULL DEFAULT '{}',
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_notification_template_availability" PRIMARY KEY ("id"),
        CONSTRAINT "FK_notification_template_availability_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_notification_template_availability_scope"
      ON "notification_template_availability" ("org_id", "module", "section", "field")
      WHERE "deleted_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_notification_template_availability_scope"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "notification_template_availability"`,
    );
  }
}
