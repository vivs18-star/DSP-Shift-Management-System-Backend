import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAvailableHoursAndThreshold1780200000000 implements MigrationInterface {
  name = 'AddAvailableHoursAndThreshold1780200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "patients" ADD COLUMN "available_hours" numeric(10,2) DEFAULT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "email_alert_configs" ADD COLUMN "low_hours_threshold" numeric(10,2) DEFAULT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "visits" ADD COLUMN "hours_subtracted" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN "hours_subtracted"`,
    );

    await queryRunner.query(
      `ALTER TABLE "email_alert_configs" DROP COLUMN "low_hours_threshold"`,
    );

    await queryRunner.query(
      `ALTER TABLE "patients" DROP COLUMN "available_hours"`,
    );
  }
}
