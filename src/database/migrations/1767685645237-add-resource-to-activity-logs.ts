import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddResourceToActivityLogs1767685640000 implements MigrationInterface {
  name = 'AddResourceToActivityLogs1767685640000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "activity_logs" ADD "resource" character varying`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "activity_logs" DROP COLUMN "resource"`,
    );
  }
}
