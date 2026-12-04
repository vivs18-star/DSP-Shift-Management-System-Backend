import { MigrationInterface, QueryRunner } from 'typeorm';

export class PublishExistingReleases1787200000005 implements MigrationInterface {
  name = 'PublishExistingReleases1787200000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "releases" SET "published" = true WHERE "published" = false
    `);
    await queryRunner.query(`
      ALTER TABLE "releases" ALTER COLUMN "published" SET DEFAULT true
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "releases" ALTER COLUMN "published" SET DEFAULT false
    `);
  }
}
