import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVisitAiReviewEscalatedAt1784410000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "ai_review_escalated_at" TIMESTAMP NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN IF EXISTS "ai_review_escalated_at"`,
    );
  }
}
