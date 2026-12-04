import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddChannelToNotifications1780200000001 implements MigrationInterface {
  name = 'AddChannelToNotifications1780200000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "notifications" ADD COLUMN "channel" character varying NOT NULL DEFAULT 'IN_APP'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "notifications" DROP COLUMN "channel"`,
    );
  }
}
