import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDeletedAtToUsers1775650000000 implements MigrationInterface {
  name = 'AddDeletedAtToUsers1775650000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columnExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'deleted_at'`,
    );
    if (columnExists.length === 0) {
      await queryRunner.query(`ALTER TABLE "users" ADD "deleted_at" TIMESTAMP`);
      console.log('✅ Added deleted_at column to users table');
    } else {
      console.log(
        'ℹ️ deleted_at column already exists in users table, skipping',
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const columnExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'deleted_at'`,
    );
    if (columnExists.length > 0) {
      await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "deleted_at"`);
      console.log('✅ Dropped deleted_at column from users table');
    }
  }
}
