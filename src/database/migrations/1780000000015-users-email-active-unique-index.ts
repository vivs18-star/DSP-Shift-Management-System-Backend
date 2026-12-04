import { MigrationInterface, QueryRunner } from 'typeorm';

export class UsersEmailActiveUniqueIndex1780000000012 implements MigrationInterface {
  name = 'UsersEmailActiveUniqueIndex1780000000012';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const activeDuplicateEmails = await queryRunner.query(`
      SELECT lower(trim("email")) AS email, COUNT(*)::int AS count
      FROM "users"
      WHERE "deleted_at" IS NULL
      GROUP BY lower(trim("email"))
      HAVING COUNT(*) > 1
    `);

    if (activeDuplicateEmails.length > 0) {
      const duplicates = activeDuplicateEmails
        .map(
          (row: { email: string; count: number }) =>
            `${row.email} (${row.count})`,
        )
        .join(', ');
      throw new Error(
        `Cannot create active users email unique index. Resolve duplicate active emails first: ${duplicates}`,
      );
    }

    const emailUniqueConstraints = await queryRunner.query(`
      SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      WHERE nsp.nspname = 'public'
        AND rel.relname = 'users'
        AND con.contype = 'u'
        AND (
          SELECT array_agg(att.attname ORDER BY ord.ordinality)
          FROM unnest(con.conkey) WITH ORDINALITY AS ord(attnum, ordinality)
          JOIN pg_attribute att
            ON att.attrelid = con.conrelid
           AND att.attnum = ord.attnum
        ) = ARRAY['email']::name[]
    `);

    for (const constraint of emailUniqueConstraints as { conname: string }[]) {
      await queryRunner.query(
        `ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "${constraint.conname}"`,
      );
    }

    await queryRunner.query(`
      UPDATE "users"
      SET "email" = lower(trim("email"))
      WHERE "email" <> lower(trim("email"))
    `);

    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_users_email_active"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_users_email_active"
      ON "users" (lower("email"))
      WHERE "deleted_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_users_email_active"`);
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email")
    `);
  }
}
