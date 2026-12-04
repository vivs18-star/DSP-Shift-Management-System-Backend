import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RG-MOB-10: offline breaks and incident reports. Devices queue break
 * start/end and incident reports with a device-generated id; these columns
 * and unique indexes let a replayed queue item return the original record.
 */
export class AddOfflineBreakIncidentSync1792600000000
  implements MigrationInterface
{
  name = 'AddOfflineBreakIncidentSync1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visit_tracking_logs" ADD COLUMN IF NOT EXISTS "client_request_id" uuid`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_visit_tracking_logs_visit_client_request_id"
       ON "visit_tracking_logs" ("visit_id", "client_request_id")
       WHERE "client_request_id" IS NOT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "shift_incidents" ADD COLUMN IF NOT EXISTS "client_request_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "shift_incidents" ADD COLUMN IF NOT EXISTS "client_captured_at" TIMESTAMP`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_shift_incidents_created_by_client_request_id"
       ON "shift_incidents" ("created_by", "client_request_id")
       WHERE "client_request_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_shift_incidents_created_by_client_request_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "shift_incidents" DROP COLUMN IF EXISTS "client_captured_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "shift_incidents" DROP COLUMN IF EXISTS "client_request_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_visit_tracking_logs_visit_client_request_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "visit_tracking_logs" DROP COLUMN IF EXISTS "client_request_id"`,
    );
  }
}
