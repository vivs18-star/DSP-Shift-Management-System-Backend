import { MigrationInterface, QueryRunner } from 'typeorm';

type LegacyScheduleDay = {
  dayOfWeek: number;
  isAvailable: boolean;
  startTime: string | null;
  endTime: string | null;
};

type LegacyTimeOff = {
  startDate: string;
  endDate: string;
  reason?: string;
};

export class AlignDspAvailabilityLegacySchema1784250000000 implements MigrationInterface {
  name = 'AlignDspAvailabilityLegacySchema1784250000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ADD COLUMN IF NOT EXISTS "status" varchar(20) NOT NULL DEFAULT 'ACTIVE'
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ADD COLUMN IF NOT EXISTS "start_date" date
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      ADD COLUMN IF NOT EXISTS "end_date" date
    `);

    const legacyColumn = await queryRunner.query(`
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'dsp_availability'
        AND column_name = 'weekly_schedule'
      LIMIT 1
    `);

    if (legacyColumn.length === 0) {
      return;
    }

    const rows: Array<{
      id: string;
      weekly_schedule: LegacyScheduleDay[] | null;
      time_off: LegacyTimeOff[] | null;
    }> = await queryRunner.query(`
      SELECT id, weekly_schedule, time_off
      FROM "dsp_availability"
    `);

    for (const row of rows) {
      await queryRunner.query(
        `
          DELETE FROM "dsp_availability_intervals"
          WHERE "day_id" IN (
            SELECT id FROM "dsp_availability_days" WHERE availability_id = $1
          )
        `,
        [row.id],
      );
      await queryRunner.query(
        `DELETE FROM "dsp_availability_days" WHERE availability_id = $1`,
        [row.id],
      );
      await queryRunner.query(
        `DELETE FROM "dsp_availability_exclude_dates" WHERE availability_id = $1`,
        [row.id],
      );

      for (const day of row.weekly_schedule ?? []) {
        const insertedDay = await queryRunner.query(
          `
            INSERT INTO "dsp_availability_days" ("availability_id", "day_of_week", "is_active")
            VALUES ($1, $2, $3)
            RETURNING id
          `,
          [row.id, day.dayOfWeek, day.isAvailable === true],
        );
        const dayId = insertedDay[0]?.id as string | undefined;
        if (!dayId || !day.isAvailable || !day.startTime || !day.endTime) {
          continue;
        }

        await queryRunner.query(
          `
            INSERT INTO "dsp_availability_intervals" ("day_id", "start_time", "end_time")
            VALUES ($1, $2::time, $3::time)
          `,
          [dayId, day.startTime, day.endTime],
        );
      }

      for (const timeOff of row.time_off ?? []) {
        if (!timeOff.startDate || !timeOff.endDate) {
          continue;
        }

        await queryRunner.query(
          `
            INSERT INTO "dsp_availability_exclude_dates" ("availability_id", "exclude_date")
            SELECT $1, d::date
            FROM generate_series($2::date, $3::date, interval '1 day') AS d
            ON CONFLICT ("availability_id", "exclude_date") DO NOTHING
          `,
          [row.id, timeOff.startDate, timeOff.endDate],
        );
      }
    }

    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      DROP COLUMN IF EXISTS "weekly_schedule"
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      DROP COLUMN IF EXISTS "time_off"
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      DROP COLUMN IF EXISTS "max_hours_per_day"
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      DROP COLUMN IF EXISTS "max_hours_per_week"
    `);
    await queryRunner.query(`
      ALTER TABLE "dsp_availability"
      DROP COLUMN IF EXISTS "updated_by"
    `);
  }

  public down(_queryRunner: QueryRunner): Promise<void> {
    return Promise.reject(
      new Error(
        'AlignDspAvailabilityLegacySchema1784250000000 is irreversible',
      ),
    );
  }
}
