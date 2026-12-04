import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuditColumnsToOrgUsers1775700000004 implements MigrationInterface {
  name = 'AddAuditColumnsToOrgUsers1775700000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columns = ['created_by', 'updated_by'];

    for (const col of columns) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'org_users' AND column_name = '${col}'`,
      );
      if (exists.length === 0) {
        await queryRunner.query(
          `ALTER TABLE "org_users" ADD "${col}" UUID REFERENCES "users"("id") ON DELETE SET NULL`,
        );
        console.log(`✅ Added ${col} column to org_users table`);
      } else {
        console.log(
          `ℹ️ ${col} column already exists in org_users table, skipping`,
        );
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const columns = ['updated_by', 'created_by'];

    for (const col of columns) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'org_users' AND column_name = '${col}'`,
      );
      if (exists.length > 0) {
        await queryRunner.query(`ALTER TABLE "org_users" DROP COLUMN "${col}"`);
        console.log(`✅ Dropped ${col} column from org_users table`);
      }
    }
  }
}
