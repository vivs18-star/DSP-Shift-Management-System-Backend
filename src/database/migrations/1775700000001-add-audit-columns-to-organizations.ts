import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuditColumnsToOrganizations1775700000001 implements MigrationInterface {
  name = 'AddAuditColumnsToOrganizations1775700000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columns = ['created_by', 'updated_by'];

    for (const col of columns) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'organizations' AND column_name = '${col}'`,
      );
      if (exists.length === 0) {
        await queryRunner.query(
          `ALTER TABLE "organizations" ADD "${col}" UUID REFERENCES "users"("id") ON DELETE SET NULL`,
        );
        console.log(`✅ Added ${col} column to organizations table`);
      } else {
        console.log(
          `ℹ️ ${col} column already exists in organizations table, skipping`,
        );
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const columns = ['updated_by', 'created_by'];

    for (const col of columns) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'organizations' AND column_name = '${col}'`,
      );
      if (exists.length > 0) {
        await queryRunner.query(
          `ALTER TABLE "organizations" DROP COLUMN "${col}"`,
        );
        console.log(`✅ Dropped ${col} column from organizations table`);
      }
    }
  }
}
