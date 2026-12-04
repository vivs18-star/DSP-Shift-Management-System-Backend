import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateFormTemplatesTable1780000000005 implements MigrationInterface {
  name = 'CreateFormTemplatesTable1780000000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'form_templates'`,
    );
    if (exists.length > 0) return;

    await queryRunner.query(`
      CREATE TABLE "form_templates" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "name" character varying(255) NOT NULL,
        "description" text,
        "entity_scope" character varying(40) NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'DRAFT',
        "current_version" integer NOT NULL DEFAULT 0,
        "draft_schema" jsonb,
        "created_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_form_templates" PRIMARY KEY ("id"),
        CONSTRAINT "FK_form_templates_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_form_templates_created_by" FOREIGN KEY ("created_by")
          REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_form_templates_org_id" ON "form_templates" ("org_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_form_templates_deleted_at" ON "form_templates" ("deleted_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_form_templates_org_scope_status" ON "form_templates" ("org_id", "entity_scope", "status") WHERE "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "form_templates"`);
  }
}
