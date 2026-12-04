import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddChecklistNotesToVisits1780200000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" ADD "client_present_note" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "visits" ADD "medication_reviewed_note" text`,
    );
    await queryRunner.query(`ALTER TABLE "visits" ADD "follow_up_note" text`);
    await queryRunner.query(
      `ALTER TABLE "visits" ADD "safety_check_note" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN "safety_check_note"`,
    );
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN "follow_up_note"`,
    );
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN "medication_reviewed_note"`,
    );
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN "client_present_note"`,
    );
  }
}
