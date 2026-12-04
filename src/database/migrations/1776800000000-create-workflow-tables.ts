import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates `workflows`, `workflow_steps`, `workflow_connections`, and `workflow_logs`
 * tables for the Workflow automation engine.
 */
export class CreateWorkflowTables1776800000000 implements MigrationInterface {
  name = 'CreateWorkflowTables1776800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const workflowsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'workflows'`,
    );
    if (workflowsExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "workflows" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "name" character varying(100) NOT NULL,
          "description" text,
          "target_object" character varying(30) NOT NULL,
          "trigger_type" character varying(30) NOT NULL,
          "status" character varying(20) NOT NULL DEFAULT 'DRAFT',
          "cron_expression" character varying(100),
          "org_id" uuid NOT NULL,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
          "deleted_at" TIMESTAMP WITH TIME ZONE,
          "created_by" uuid,
          "updated_by" uuid,
          "deleted_by" uuid,
          CONSTRAINT "PK_workflows" PRIMARY KEY ("id"),
          CONSTRAINT "FK_workflows_org" FOREIGN KEY ("org_id")
            REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_workflows_created_by" FOREIGN KEY ("created_by")
            REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_workflows_updated_by" FOREIGN KEY ("updated_by")
            REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_workflows_deleted_by" FOREIGN KEY ("deleted_by")
            REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_workflows_org_id" ON "workflows" ("org_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_workflows_deleted_at" ON "workflows" ("deleted_at")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_workflows_org_status_active" ON "workflows" ("org_id", "status") WHERE "deleted_at" IS NULL`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_workflows_org_target" ON "workflows" ("org_id", "target_object") WHERE "deleted_at" IS NULL`,
      );
      console.log('✅ Created workflows table');
    }

    const stepsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'workflow_steps'`,
    );
    if (stepsExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "workflow_steps" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "workflow_id" uuid NOT NULL,
          "type" character varying(30) NOT NULL,
          "label" character varying(150) NOT NULL,
          "position_x" integer NOT NULL DEFAULT 0,
          "position_y" integer NOT NULL DEFAULT 0,
          "properties" jsonb,
          "sort_order" integer NOT NULL DEFAULT 0,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
          CONSTRAINT "PK_workflow_steps" PRIMARY KEY ("id"),
          CONSTRAINT "FK_workflow_steps_workflow" FOREIGN KEY ("workflow_id")
            REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_workflow_steps_workflow_id" ON "workflow_steps" ("workflow_id")`,
      );
      console.log('✅ Created workflow_steps table');
    }

    const connectionsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'workflow_connections'`,
    );
    if (connectionsExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "workflow_connections" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "workflow_id" uuid NOT NULL,
          "from_step_id" uuid NOT NULL,
          "to_step_id" uuid NOT NULL,
          "label" character varying(100),
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          CONSTRAINT "PK_workflow_connections" PRIMARY KEY ("id"),
          CONSTRAINT "FK_workflow_connections_workflow" FOREIGN KEY ("workflow_id")
            REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_workflow_connections_from_step" FOREIGN KEY ("from_step_id")
            REFERENCES "workflow_steps"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_workflow_connections_to_step" FOREIGN KEY ("to_step_id")
            REFERENCES "workflow_steps"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "UQ_workflow_connections_pair" UNIQUE ("workflow_id", "from_step_id", "to_step_id")
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_workflow_connections_workflow_id" ON "workflow_connections" ("workflow_id")`,
      );
      console.log('✅ Created workflow_connections table');
    }

    const logsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'workflow_logs'`,
    );
    if (logsExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "workflow_logs" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "workflow_id" uuid NOT NULL,
          "org_id" uuid NOT NULL,
          "triggered_at" TIMESTAMP NOT NULL DEFAULT now(),
          "status" character varying(20) NOT NULL,
          "trigger_context" jsonb,
          "step_results" jsonb,
          "completed_at" TIMESTAMP,
          "error_message" text,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          CONSTRAINT "PK_workflow_logs" PRIMARY KEY ("id"),
          CONSTRAINT "FK_workflow_logs_workflow" FOREIGN KEY ("workflow_id")
            REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_workflow_logs_workflow_id" ON "workflow_logs" ("workflow_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_workflow_logs_workflow_triggered" ON "workflow_logs" ("workflow_id", "triggered_at" DESC)`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_workflow_logs_org_id" ON "workflow_logs" ("org_id")`,
      );
      console.log('✅ Created workflow_logs table');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const logsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'workflow_logs'`,
    );
    if (logsExists.length > 0) {
      await queryRunner.query(`DROP TABLE "workflow_logs"`);
    }

    const connectionsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'workflow_connections'`,
    );
    if (connectionsExists.length > 0) {
      await queryRunner.query(`DROP TABLE "workflow_connections"`);
    }

    const stepsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'workflow_steps'`,
    );
    if (stepsExists.length > 0) {
      await queryRunner.query(`DROP TABLE "workflow_steps"`);
    }

    const workflowsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'workflows'`,
    );
    if (workflowsExists.length > 0) {
      await queryRunner.query(`DROP TABLE "workflows"`);
    }

    console.log('✅ Reverted workflow tables migration');
  }
}
