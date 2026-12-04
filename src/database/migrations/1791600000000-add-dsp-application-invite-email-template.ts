import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDspApplicationInviteEmailTemplate1791600000000 implements MigrationInterface {
  name = 'AddDspApplicationInviteEmailTemplate1791600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "organizations"
      ADD COLUMN IF NOT EXISTS "dsp_application_invite_email_subject" character varying(200),
      ADD COLUMN IF NOT EXISTS "dsp_application_invite_email_body" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "organizations"
      DROP COLUMN IF EXISTS "dsp_application_invite_email_body",
      DROP COLUMN IF EXISTS "dsp_application_invite_email_subject"
    `);
  }
}
