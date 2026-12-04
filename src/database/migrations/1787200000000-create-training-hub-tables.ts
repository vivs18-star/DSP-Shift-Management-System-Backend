import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTrainingHubTables1787200000000 implements MigrationInterface {
  name = 'CreateTrainingHubTables1787200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "training_contents" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "content_type" varchar(30) NOT NULL,
        "category" varchar(40) NOT NULL,
        "title" varchar(200) NOT NULL,
        "short_description" text NOT NULL,
        "audience_roles" text[] NOT NULL DEFAULT '{}',
        "owner_name" varchar(200) NOT NULL,
        "keywords" text[] NOT NULL DEFAULT '{}',
        "status" varchar(20) NOT NULL DEFAULT 'DRAFT',
        "duration_seconds" int,
        "launch_path" varchar(500),
        "asset_file_id" uuid,
        "caption_file_id" uuid,
        "external_url" varchar(2000),
        "allow_download" boolean NOT NULL DEFAULT true,
        "published_at" timestamptz,
        "content_updated_at" timestamptz NOT NULL DEFAULT now(),
        "created_by" uuid,
        "updated_by" uuid,
        "published_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_training_contents" PRIMARY KEY ("id"),
        CONSTRAINT "FK_training_contents_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_training_contents_created_by" FOREIGN KEY ("created_by")
          REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_training_contents_updated_by" FOREIGN KEY ("updated_by")
          REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_training_contents_published_by" FOREIGN KEY ("published_by")
          REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_training_contents_type" CHECK (
          "content_type" IN ('VIDEO', 'SELF_GUIDED', 'SOP_GUIDE', 'QUICK_RESOURCE')
        ),
        CONSTRAINT "CHK_training_contents_category" CHECK (
          "category" IN (
            'PLATFORM_BASICS',
            'SCHEDULING',
            'CLINICAL_NOTES',
            'TELEHEALTH_SESSIONS',
            'INTAKE',
            'INSURANCE_BILLING',
            'COMPLIANCE',
            'SUPPORT'
          )
        ),
        CONSTRAINT "CHK_training_contents_status" CHECK (
          "status" IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')
        )
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_training_contents_org_status"
      ON "training_contents" ("org_id", "status")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_training_contents_org_type"
      ON "training_contents" ("org_id", "content_type")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_training_contents_org_category"
      ON "training_contents" ("org_id", "category")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_training_contents_org_updated"
      ON "training_contents" ("org_id", "content_updated_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_training_contents_keywords_gin"
      ON "training_contents" USING GIN ("keywords")
    `);

    // Seed published self-guided DSP walkthrough for every existing org.
    await queryRunner.query(`
      INSERT INTO "training_contents" (
        "org_id",
        "content_type",
        "category",
        "title",
        "short_description",
        "audience_roles",
        "owner_name",
        "keywords",
        "status",
        "launch_path",
        "allow_download",
        "published_at",
        "content_updated_at"
      )
      SELECT
        o."id",
        'SELF_GUIDED',
        'PLATFORM_BASICS',
        'DSP Platform Walkthrough',
        'Interactive guided tour of the Revergrand DSP experience. Start or continue where you left off.',
        ARRAY['DSP']::text[],
        'Revergrand Training',
        ARRAY['dsp', 'walkthrough', 'self-guided', 'platform basics']::text[],
        'PUBLISHED',
        '/training/dsp?mode=full',
        false,
        now(),
        now()
      FROM "organizations" o
      WHERE NOT EXISTS (
        SELECT 1 FROM "training_contents" tc
        WHERE tc."org_id" = o."id"
          AND tc."content_type" = 'SELF_GUIDED'
          AND tc."launch_path" = '/training/dsp?mode=full'
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "training_contents"`);
  }
}
