import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRolePermissionHistoryTable1780400000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "role_permission_history" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "role_id" uuid NOT NULL,
        "module" character varying(50) NOT NULL,
        "permission_type" character varying(50) NOT NULL,
        "before_value" boolean NOT NULL,
        "after_value" boolean NOT NULL,
        "changed_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_role_permission_history_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_role_permission_history_role_id" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_role_permission_history_changed_by" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "role_permission_history"`);
  }
}
