import { MigrationInterface, QueryRunner } from 'typeorm';

export class FilesTable1776100000000 implements MigrationInterface {
  name = 'FilesTable1776100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'files'`,
    );
    if (exists.length > 0) return;

    await queryRunner.query(`
      CREATE TABLE "files" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "storage_path" character varying(1024) NOT NULL,
        "original_filename" character varying(512) NOT NULL,
        "byte_size" integer NOT NULL,
        "mime_type" character varying(255),
        "document_type" character varying(100),
        "version_label" character varying(50),
        "uploaded_by_user_id" uuid,
        "related_entity_type" character varying(50) NOT NULL,
        "related_entity_id" uuid NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_files" PRIMARY KEY ("id"),
        CONSTRAINT "FK_files_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_files_uploaded_by" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_files_org_id" ON "files" ("org_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_files_related" ON "files" ("related_entity_type", "related_entity_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_files_created_at" ON "files" ("created_at")`,
    );

    console.log('✅ Created files table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "files"`);
  }
}
