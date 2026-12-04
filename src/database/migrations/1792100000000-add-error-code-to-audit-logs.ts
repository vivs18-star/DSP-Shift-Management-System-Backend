import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddErrorCodeToAuditLogs1792100000000 implements MigrationInterface {
  name = 'AddErrorCodeToAuditLogs1792100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "audit_logs"
      ADD COLUMN IF NOT EXISTS "error_code" character varying(80)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "audit_logs" DROP COLUMN IF EXISTS "error_code"
    `);
  }
}
