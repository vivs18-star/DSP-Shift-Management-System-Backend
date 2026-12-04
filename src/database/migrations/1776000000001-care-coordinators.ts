import { MigrationInterface, QueryRunner } from 'typeorm';

export class CareCoordinators1776000000001 implements MigrationInterface {
  name = 'CareCoordinators1776000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const ccExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'care_coordinators'`,
    );
    if (ccExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "care_coordinators" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "org_id" uuid NOT NULL,
          "first_name" character varying(255) NOT NULL,
          "last_name" character varying(255) NOT NULL,
          "email" character varying(255) NOT NULL,
          "phone" character varying(50),
          "type" character varying(50) NOT NULL,
          "user_id" uuid,
          "deleted_at" TIMESTAMP WITH TIME ZONE,
          "created_by" uuid,
          "updated_by" uuid,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
          CONSTRAINT "PK_care_coordinators" PRIMARY KEY ("id"),
          CONSTRAINT "FK_care_coordinators_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_care_coordinators_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_care_coordinators_org_id" ON "care_coordinators" ("org_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_care_coordinators_deleted_at" ON "care_coordinators" ("deleted_at")`,
      );
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_care_coordinators_org_email_active" ON "care_coordinators" ("org_id", lower("email")) WHERE "deleted_at" IS NULL`,
      );
      console.log('✅ Created care_coordinators table');
    }

    const junctionExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'care_coordinator_patients'`,
    );
    if (junctionExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "care_coordinator_patients" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "care_coordinator_id" uuid NOT NULL,
          "patient_id" uuid NOT NULL,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          CONSTRAINT "PK_care_coordinator_patients" PRIMARY KEY ("id"),
          CONSTRAINT "UQ_ccp_coordinator_patient" UNIQUE ("care_coordinator_id", "patient_id"),
          CONSTRAINT "FK_ccp_coordinator" FOREIGN KEY ("care_coordinator_id") REFERENCES "care_coordinators"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_ccp_patient" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_ccp_coordinator" ON "care_coordinator_patients" ("care_coordinator_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_ccp_patient" ON "care_coordinator_patients" ("patient_id")`,
      );
      console.log('✅ Created care_coordinator_patients table');
    }

    // Seed RBAC row for CARE_COORDINATORS (Admin + SuperAdmin full access)
    const roles = await queryRunner.query(
      `SELECT id, slug FROM "roles" WHERE slug IN ('SUPERADMIN', 'ADMIN')`,
    );
    for (const role of roles as { id: string; slug: string }[]) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM "role_permissions" WHERE "role_id" = $1 AND "module" = $2`,
        [role.id, 'CARE_COORDINATORS'],
      );
      if (exists.length > 0) continue;
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
         VALUES ($1, $2, true, true, true, true)`,
        [role.id, 'CARE_COORDINATORS'],
      );
    }
    console.log('✅ Seeded CARE_COORDINATORS role_permissions');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "role_permissions" WHERE "module" = 'CARE_COORDINATORS'`,
    );

    const junctionExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'care_coordinator_patients'`,
    );
    if (junctionExists.length > 0) {
      await queryRunner.query(`DROP TABLE "care_coordinator_patients"`);
    }

    const ccExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'care_coordinators'`,
    );
    if (ccExists.length > 0) {
      await queryRunner.query(`DROP TABLE "care_coordinators"`);
    }
  }
}
