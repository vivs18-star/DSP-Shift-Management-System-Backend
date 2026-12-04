import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1775195567476 implements MigrationInterface {
  name = 'Migration1775195567476';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // --- org_users: remove old constraints and indexes if they exist ---
    const dropFk = async (fk: string) => {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'org_users' AND constraint_name = '${fk}'`,
      );
      if (exists.length > 0)
        await queryRunner.query(
          `ALTER TABLE "org_users" DROP CONSTRAINT "${fk}"`,
        );
    };
    const dropIdx = async (idx: string) => {
      const exists = await queryRunner.query(
        `SELECT 1 FROM pg_indexes WHERE tablename = 'org_users' AND indexname = '${idx}'`,
      );
      if (exists.length > 0)
        await queryRunner.query(`DROP INDEX "public"."${idx}"`);
    };

    await dropFk('FK_888544af4e3f2f6607edc5c334e');
    await dropFk('FK_91bdfbf80cce12792eebd7979e8');
    await dropIdx('IDX_888544af4e3f2f6607edc5c334');
    await dropIdx('IDX_91bdfbf80cce12792eebd7979e');

    // --- audit_logs: create table if not exists ---
    const auditLogExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'audit_logs'`,
    );
    if (auditLogExists.length === 0) {
      await queryRunner.query(
        `CREATE TABLE "audit_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "service_name" character varying(50), "operation_type" character varying(100), "request_url" text, "request_method" character varying(10), "request_headers" jsonb, "request_body" text, "response_status_code" integer, "response_headers" jsonb, "response_body" text, "success" boolean NOT NULL DEFAULT false, "error_message" text, "duration_ms" integer, "actor_user_id" uuid, "org_id" uuid, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_1bb179d048bbc581caa3b013439" PRIMARY KEY ("id"))`,
      );
      console.log('✅ Created audit_logs table');
    } else {
      console.log('ℹ️ audit_logs table already exists, skipping creation');
    }

    // --- org_users: restore indexes and constraints ---
    await queryRunner.query(
      `CREATE INDEX "IDX_888544af4e3f2f6607edc5c334" ON "org_users" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_91bdfbf80cce12792eebd7979e" ON "org_users" ("org_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" ADD CONSTRAINT "FK_888544af4e3f2f6607edc5c334e" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" ADD CONSTRAINT "FK_91bdfbf80cce12792eebd7979e8" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    // --- audit_logs: add FKs if not exist ---
    const checkFk = async (table: string, fk: string) => {
      return (
        (
          await queryRunner.query(
            `SELECT 1 FROM information_schema.table_constraints WHERE table_name = '${table}' AND constraint_name = '${fk}'`,
          )
        ).length > 0
      );
    };

    if (!(await checkFk('audit_logs', 'FK_f160d97a931844109de9d04228f'))) {
      await queryRunner.query(
        `ALTER TABLE "audit_logs" ADD CONSTRAINT "FK_f160d97a931844109de9d04228f" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
      );
    }
    if (!(await checkFk('audit_logs', 'FK_8f3655b4b607ce3e7a3fb906784'))) {
      await queryRunner.query(
        `ALTER TABLE "audit_logs" ADD CONSTRAINT "FK_8f3655b4b607ce3e7a3fb906784" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const dropFk = async (table: string, fk: string) => {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.table_constraints WHERE table_name = '${table}' AND constraint_name = '${fk}'`,
      );
      if (exists.length > 0)
        await queryRunner.query(
          `ALTER TABLE "${table}" DROP CONSTRAINT "${fk}"`,
        );
    };

    await dropFk('audit_logs', 'FK_8f3655b4b607ce3e7a3fb906784');
    await dropFk('audit_logs', 'FK_f160d97a931844109de9d04228f');
    await dropFk('org_users', 'FK_91bdfbf80cce12792eebd7979e8');
    await dropFk('org_users', 'FK_888544af4e3f2f6607edc5c334e');

    const dropIdx = async (idx: string) => {
      const exists = await queryRunner.query(
        `SELECT 1 FROM pg_indexes WHERE indexname = '${idx}'`,
      );
      if (exists.length > 0)
        await queryRunner.query(`DROP INDEX "public"."${idx}"`);
    };

    await dropIdx('IDX_91bdfbf80cce12792eebd7979e');
    await dropIdx('IDX_888544af4e3f2f6607edc5c334');

    const auditExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'audit_logs'`,
    );
    if (auditExists.length > 0)
      await queryRunner.query(`DROP TABLE "audit_logs"`);

    // Restore org_users original state (best effort)
    await queryRunner.query(
      `CREATE INDEX "IDX_91bdfbf80cce12792eebd7979e" ON "org_users" ("org_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_888544af4e3f2f6607edc5c334" ON "org_users" ("user_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" ADD CONSTRAINT "FK_91bdfbf80cce12792eebd7979e8" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" ADD CONSTRAINT "FK_888544af4e3f2f6607edc5c334e" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }
}
