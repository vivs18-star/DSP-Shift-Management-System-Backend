import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1770096621378 implements MigrationInterface {
  name = 'Migration1770096621378';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "org_users" DROP CONSTRAINT "FK_91bdfbf80cce12792eebd7979e8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" DROP CONSTRAINT "FK_888544af4e3f2f6607edc5c334e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_91bdfbf80cce12792eebd7979e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_888544af4e3f2f6607edc5c334"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_04cc7f4e4e0add96771d31c15b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_69d5db03c361e1c683e18551b1"`,
    );
    await queryRunner.query(
      `CREATE TABLE "visit_tracking_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "visit_id" uuid NOT NULL, "latitude" character varying, "longitude" character varying, "ip_address" character varying, "status" character varying NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_7f1dbc115126c7a396fe0fbab5d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "organizations" ALTER COLUMN "geofence_tolerance" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "organizations" ALTER COLUMN "data_retention" SET NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_888544af4e3f2f6607edc5c334" ON "org_users" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_91bdfbf80cce12792eebd7979e" ON "org_users" ("org_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" ADD CONSTRAINT "FK_888544af4e3f2f6607edc5c334e" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" ADD CONSTRAINT "FK_91bdfbf80cce12792eebd7979e8" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "visit_tracking_logs" ADD CONSTRAINT "FK_655147c33326296ec967a9c2eb4" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visit_tracking_logs" DROP CONSTRAINT "FK_655147c33326296ec967a9c2eb4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" DROP CONSTRAINT "FK_91bdfbf80cce12792eebd7979e8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" DROP CONSTRAINT "FK_888544af4e3f2f6607edc5c334e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_91bdfbf80cce12792eebd7979e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_888544af4e3f2f6607edc5c334"`,
    );
    await queryRunner.query(
      `ALTER TABLE "organizations" ALTER COLUMN "data_retention" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "organizations" ALTER COLUMN "geofence_tolerance" DROP NOT NULL`,
    );
    await queryRunner.query(`DROP TABLE "visit_tracking_logs"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_69d5db03c361e1c683e18551b1" ON "caregiver_patient" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_04cc7f4e4e0add96771d31c15b" ON "caregiver_patient" ("patient_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_888544af4e3f2f6607edc5c334" ON "org_users" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_91bdfbf80cce12792eebd7979e" ON "org_users" ("org_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" ADD CONSTRAINT "FK_888544af4e3f2f6607edc5c334e" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "org_users" ADD CONSTRAINT "FK_91bdfbf80cce12792eebd7979e8" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }
}
