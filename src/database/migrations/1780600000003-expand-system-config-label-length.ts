import { MigrationInterface, QueryRunner } from 'typeorm';

export class ExpandSystemConfigLabelLength1780600000001 implements MigrationInterface {
  name = 'ExpandSystemConfigLabelLength1780600000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "system_configs" ALTER COLUMN "label" TYPE text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "system_configs" ALTER COLUMN "label" TYPE character varying(100)`,
    );
  }
}
