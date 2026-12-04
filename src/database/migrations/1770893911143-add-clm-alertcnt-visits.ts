import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1770893911143 implements MigrationInterface {
  name = 'Migration1770893911143';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" ADD "running_alert_count" integer NOT NULL DEFAULT '0'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN "running_alert_count"`,
    );
  }
}
