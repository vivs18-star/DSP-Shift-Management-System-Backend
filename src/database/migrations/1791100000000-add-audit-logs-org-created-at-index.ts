import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuditLogsOrgCreatedAtIndex1791100000000 implements MigrationInterface {
  name = 'AddAuditLogsOrgCreatedAtIndex1791100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_audit_logs_org_created_at"
      ON "audit_logs" ("org_id", "created_at" DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_audit_logs_org_created_at"`,
    );
  }
}
