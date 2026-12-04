import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSupportTicketAssignedGroup1785930000000 implements MigrationInterface {
  name = 'AddSupportTicketAssignedGroup1785930000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "support_tickets"
        ADD COLUMN IF NOT EXISTS "assigned_to_group_id" uuid NULL
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'FK_support_tickets_assigned_to_group_id'
        ) THEN
          ALTER TABLE "support_tickets"
            ADD CONSTRAINT "FK_support_tickets_assigned_to_group_id"
            FOREIGN KEY ("assigned_to_group_id")
            REFERENCES "groups"("id")
            ON DELETE SET NULL
            ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_support_tickets_assigned_to_group_id"
        ON "support_tickets" ("assigned_to_group_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_support_tickets_assigned_to_group_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "support_tickets"
        DROP CONSTRAINT IF EXISTS "FK_support_tickets_assigned_to_group_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "support_tickets"
        DROP COLUMN IF EXISTS "assigned_to_group_id"
    `);
  }
}
