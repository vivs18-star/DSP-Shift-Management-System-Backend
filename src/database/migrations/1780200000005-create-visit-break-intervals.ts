import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVisitBreakIntervals1780200000003 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "visit_break_intervals" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "visit_id" uuid NOT NULL, "type" character varying(20) NOT NULL, "started_at" TIMESTAMP NOT NULL, "ended_at" TIMESTAMP NOT NULL, "start_latitude" character varying, "start_longitude" character varying, "end_latitude" character varying, "end_longitude" character varying, "start_ip_address" character varying, "end_ip_address" character varying, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_visit_break_intervals_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_visit_break_intervals_visit_id" ON "visit_break_intervals" ("visit_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "visit_break_intervals" ADD CONSTRAINT "FK_visit_break_intervals_visit" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visit_break_intervals" DROP CONSTRAINT "FK_visit_break_intervals_visit"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_visit_break_intervals_visit_id"`,
    );
    await queryRunner.query(`DROP TABLE "visit_break_intervals"`);
  }
}
