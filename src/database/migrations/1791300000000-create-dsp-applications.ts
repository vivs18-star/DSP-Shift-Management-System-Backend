import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDspApplications1791300000000 implements MigrationInterface {
  name = 'CreateDspApplications1791300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // --- Organization columns for public application link ---
    await queryRunner.query(
      `ALTER TABLE "organizations"
       ADD COLUMN IF NOT EXISTS "dsp_application_token" character varying(64) UNIQUE`,
    );
    await queryRunner.query(
      `ALTER TABLE "organizations"
       ADD COLUMN IF NOT EXISTS "dsp_application_enabled" boolean NOT NULL DEFAULT false`,
    );

    // --- DSP Applications table ---
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "dsp_applications" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "first_name" character varying(100) NOT NULL,
        "last_name" character varying(100) NOT NULL,
        "email" character varying(150) NOT NULL,
        "phone" character varying(20) NOT NULL,
        "address_line1" character varying(255),
        "city" character varying(100),
        "state" character varying(50),
        "zip" character varying(20),
        "county" character varying(100),
        "emergency_shift_coverage" boolean NOT NULL DEFAULT false,
        "able_to_transport" boolean NOT NULL DEFAULT false,
        "has_own_vehicle" boolean NOT NULL DEFAULT false,
        "medication_management" boolean NOT NULL DEFAULT false,
        "medical_equipment" boolean NOT NULL DEFAULT false,
        "pbsp_support" boolean NOT NULL DEFAULT false,
        "ois_certification" boolean NOT NULL DEFAULT false,
        "about_me" text,
        "other_nurse_skills" text,
        "other_unwilling_tasks" text,
        "signature_name" character varying(200) NOT NULL,
        "signed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "status" character varying(20) NOT NULL DEFAULT 'NEW',
        "created_user_id" uuid,
        "submitter_ip" character varying(45),
        "submitted_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_dsp_applications" PRIMARY KEY ("id"),
        CONSTRAINT "FK_dsp_applications_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_dsp_applications_created_user"
          FOREIGN KEY ("created_user_id") REFERENCES "users"("id")
          ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_dsp_applications_org_id"
       ON "dsp_applications" ("org_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_dsp_applications_status"
       ON "dsp_applications" ("status")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_dsp_applications_email"
       ON "dsp_applications" ("email")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_dsp_applications_submitted_at"
       ON "dsp_applications" ("submitted_at" DESC)`,
    );

    // --- DSP Application Selections table ---
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "dsp_application_selections" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "application_id" uuid NOT NULL,
        "system_config_id" uuid NOT NULL,
        "weekday" character varying(10),
        "explanation" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_dsp_application_selections" PRIMARY KEY ("id"),
        CONSTRAINT "FK_dsp_app_sel_application"
          FOREIGN KEY ("application_id") REFERENCES "dsp_applications"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_dsp_app_sel_system_config"
          FOREIGN KEY ("system_config_id") REFERENCES "system_configs"("id")
          ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_dsp_app_sel_application_id"
       ON "dsp_application_selections" ("application_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_dsp_app_sel_application_id"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "dsp_application_selections"`,
    );

    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_dsp_applications_submitted_at"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_dsp_applications_email"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_dsp_applications_status"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_dsp_applications_org_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "dsp_applications"`);

    await queryRunner.query(
      `ALTER TABLE "organizations" DROP COLUMN IF EXISTS "dsp_application_enabled"`,
    );
    await queryRunner.query(
      `ALTER TABLE "organizations" DROP COLUMN IF EXISTS "dsp_application_token"`,
    );
  }
}
