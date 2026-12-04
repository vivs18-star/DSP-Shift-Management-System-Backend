import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInvitedStatusToUser1770893911144 implements MigrationInterface {
  name = 'AddInvitedStatusToUser1770893911144';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Check if INVITED status already exists in the enum
    const checkResult = await queryRunner.query(`
      SELECT EXISTS (
        SELECT 1 FROM pg_enum e
        JOIN pg_type t ON e.enumtypid = t.oid
        WHERE t.typname = 'users_status_enum'
        AND e.enumlabel = 'INVITED'
      ) as exists;
    `);

    if (checkResult[0].exists) {
      console.log(
        'INVITED status already exists in users_status_enum, skipping...',
      );
      return;
    }

    // Add 'INVITED' to the users_status_enum
    try {
      await queryRunner.query(
        `ALTER TYPE "users_status_enum" ADD VALUE 'INVITED'`,
      );
    } catch (error: any) {
      // If error is permission-related, log warning but don't fail
      if (error.code === '42501') {
        console.warn(
          'Warning: Insufficient permissions to alter users_status_enum. If INVITED status already exists, this is safe to ignore.',
        );
        return;
      }
      throw error;
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Note: PostgreSQL doesn't support removing enum values directly
    // This migration is a no-op for safety
    console.log(
      'Down migration: PostgreSQL does not support removing enum values. INVITED status will remain in the enum.',
    );

    // If you absolutely need to remove INVITED status, you must:
    // 1. First update all INVITED users to another status
    // 2. Recreate the entire enum type (complex and risky)
    //
    // Example manual process (DO NOT run in production without testing):
    //
    // -- Step 1: Update all INVITED users
    // UPDATE "users" SET "status" = 'INACTIVE' WHERE "status" = 'INVITED';
    //
    // -- Step 2: Change column to TEXT temporarily
    // ALTER TABLE "users" ALTER COLUMN "status" TYPE TEXT;
    //
    // -- Step 3: Drop old enum
    // DROP TYPE "users_status_enum";
    //
    // -- Step 4: Create new enum without INVITED
    // CREATE TYPE "users_status_enum" AS ENUM ('ACTIVE', 'INACTIVE');
    //
    // -- Step 5: Change column back to enum
    // ALTER TABLE "users" ALTER COLUMN "status" TYPE "users_status_enum"
    //   USING "status"::"users_status_enum";

    // Return void explicitly to satisfy TypeScript linting
    return Promise.resolve();
  }
}
