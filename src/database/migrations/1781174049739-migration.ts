import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1781174049739 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "action_items" ADD "send_auto_notifications" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "action_items" DROP COLUMN "send_auto_notifications"`,
    );
  }
}
