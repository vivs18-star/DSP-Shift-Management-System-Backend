import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWorkflowNotificationDeliveryLogs1780000000018 implements MigrationInterface {
  name = 'CreateWorkflowNotificationDeliveryLogs1780000000018';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "workflow_notification_delivery_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "workflow_id" uuid,
        "org_id" uuid NOT NULL,
        "template_id" uuid,
        "user_id" uuid,
        "channel" character varying(30) NOT NULL,
        "status" character varying(30) NOT NULL,
        "recipient" character varying(200),
        "error_message" text,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_workflow_notification_delivery_logs" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_workflow_notification_delivery_logs_org_channel" ON "workflow_notification_delivery_logs" ("org_id", "channel")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_workflow_notification_delivery_logs_org_channel"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "workflow_notification_delivery_logs"`,
    );
  }
}
