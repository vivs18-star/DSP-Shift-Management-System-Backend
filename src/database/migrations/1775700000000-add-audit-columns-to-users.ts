import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuditColumnsToUsers1775700000000 implements MigrationInterface {
  name = 'AddAuditColumnsToUsers1775700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columns = ['created_by', 'updated_by', 'deleted_by'];

    for (const col of columns) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = '${col}'`,
      );
      if (exists.length === 0) {
        await queryRunner.query(
          `ALTER TABLE "users" ADD "${col}" UUID REFERENCES "users"("id") ON DELETE SET NULL`,
        );
        console.log(`✅ Added ${col} column to users table`);
      } else {
        console.log(`ℹ️ ${col} column already exists in users table, skipping`);
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const columns = ['deleted_by', 'updated_by', 'created_by'];

    for (const col of columns) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = '${col}'`,
      );
      if (exists.length > 0) {
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "${col}"`);
        console.log(`✅ Dropped ${col} column from users table`);
      }
    }
  }
}
