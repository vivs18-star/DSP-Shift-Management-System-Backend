import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLocationReferenceTables1791700000000 implements MigrationInterface {
  name = 'CreateLocationReferenceTables1791700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "countries" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" varchar(120) NOT NULL,
        "code" char(2) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_countries" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_countries_code" UNIQUE ("code"),
        CONSTRAINT "UQ_countries_name" UNIQUE ("name")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "states" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "country_id" uuid NOT NULL,
        "name" varchar(120) NOT NULL,
        "code" varchar(10) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_states" PRIMARY KEY ("id"),
        CONSTRAINT "FK_states_country" FOREIGN KEY ("country_id")
          REFERENCES "countries"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_states_country_code" UNIQUE ("country_id", "code"),
        CONSTRAINT "UQ_states_country_name" UNIQUE ("country_id", "name")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_states_country_id"
      ON "states" ("country_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "counties" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "state_id" uuid NOT NULL,
        "name" varchar(200) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_counties" PRIMARY KEY ("id"),
        CONSTRAINT "FK_counties_state" FOREIGN KEY ("state_id")
          REFERENCES "states"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_counties_state_name" UNIQUE ("state_id", "name")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_counties_state_id"
      ON "counties" ("state_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "cities" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "state_id" uuid NOT NULL,
        "name" varchar(200) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cities" PRIMARY KEY ("id"),
        CONSTRAINT "FK_cities_state" FOREIGN KEY ("state_id")
          REFERENCES "states"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_cities_state_name" UNIQUE ("state_id", "name")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_cities_state_id"
      ON "cities" ("state_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_cities_state_name_lower"
      ON "cities" ("state_id", lower("name"))
    `);

    await queryRunner.query(`
      INSERT INTO "countries" ("name", "code")
      VALUES ('United States', 'US')
      ON CONFLICT ("code") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "cities"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "counties"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "states"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "countries"`);
  }
}
