import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddClockOutReminderSettings1786600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasGeofenceUnit = await queryRunner.hasColumn(
      'organizations',
      'geofence_tolerance_unit',
    );

    if (!hasGeofenceUnit) {
      await queryRunner.addColumn(
        'organizations',
        new TableColumn({
          name: 'geofence_tolerance_unit',
          type: 'varchar',
          length: '8',
          isNullable: false,
          default: "'FEET'",
        }),
      );
    }

    const orgTable = await queryRunner.getTable('organizations');
    const geofenceColumn = orgTable?.findColumnByName('geofence_tolerance');
    if (geofenceColumn?.type === 'integer' || geofenceColumn?.type === 'int') {
      await queryRunner.query(
        `UPDATE "organizations" SET "geofence_tolerance" = ROUND("geofence_tolerance" * 3.28084)::integer WHERE "geofence_tolerance" IS NOT NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE "organizations" ALTER COLUMN "geofence_tolerance" TYPE decimal(10,4) USING "geofence_tolerance"::decimal`,
      );
    }

    const hasOrgDistance = await queryRunner.hasColumn(
      'organizations',
      'clock_out_reminder_distance_value',
    );
    if (!hasOrgDistance) {
      await queryRunner.addColumns('organizations', [
        new TableColumn({
          name: 'clock_out_reminder_distance_value',
          type: 'decimal',
          precision: 10,
          scale: 4,
          isNullable: false,
          default: 0.5,
        }),
        new TableColumn({
          name: 'clock_out_reminder_distance_unit',
          type: 'varchar',
          length: '8',
          isNullable: false,
          default: "'MILES'",
        }),
      ]);
    }

    const hasOrgHours = await queryRunner.hasColumn(
      'organizations',
      'clock_out_reminder_hours',
    );
    if (!hasOrgHours) {
      await queryRunner.addColumn(
        'organizations',
        new TableColumn({
          name: 'clock_out_reminder_hours',
          type: 'decimal',
          precision: 6,
          scale: 2,
          isNullable: false,
          default: 8,
        }),
      );
    }

    const hasUserDistance = await queryRunner.hasColumn(
      'org_users',
      'clock_out_reminder_distance_value',
    );
    if (!hasUserDistance) {
      await queryRunner.addColumns('org_users', [
        new TableColumn({
          name: 'clock_out_reminder_distance_value',
          type: 'decimal',
          precision: 10,
          scale: 4,
          isNullable: true,
        }),
        new TableColumn({
          name: 'clock_out_reminder_distance_unit',
          type: 'varchar',
          length: '8',
          isNullable: true,
        }),
      ]);
    }

    const hasUserHours = await queryRunner.hasColumn(
      'org_users',
      'clock_out_reminder_hours',
    );
    if (!hasUserHours) {
      await queryRunner.addColumn(
        'org_users',
        new TableColumn({
          name: 'clock_out_reminder_hours',
          type: 'decimal',
          precision: 6,
          scale: 2,
          isNullable: true,
        }),
      );
    }

    const hasVisitSentAt = await queryRunner.hasColumn(
      'visits',
      'clock_out_reminder_sent_at',
    );
    if (!hasVisitSentAt) {
      await queryRunner.addColumn(
        'visits',
        new TableColumn({
          name: 'clock_out_reminder_sent_at',
          type: 'timestamp',
          isNullable: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('visits', 'clock_out_reminder_sent_at')) {
      await queryRunner.dropColumn('visits', 'clock_out_reminder_sent_at');
    }

    if (await queryRunner.hasColumn('org_users', 'clock_out_reminder_hours')) {
      await queryRunner.dropColumn('org_users', 'clock_out_reminder_hours');
    }
    if (
      await queryRunner.hasColumn(
        'org_users',
        'clock_out_reminder_distance_unit',
      )
    ) {
      await queryRunner.dropColumn(
        'org_users',
        'clock_out_reminder_distance_unit',
      );
    }
    if (
      await queryRunner.hasColumn(
        'org_users',
        'clock_out_reminder_distance_value',
      )
    ) {
      await queryRunner.dropColumn(
        'org_users',
        'clock_out_reminder_distance_value',
      );
    }

    if (
      await queryRunner.hasColumn('organizations', 'clock_out_reminder_hours')
    ) {
      await queryRunner.dropColumn('organizations', 'clock_out_reminder_hours');
    }
    if (
      await queryRunner.hasColumn(
        'organizations',
        'clock_out_reminder_distance_unit',
      )
    ) {
      await queryRunner.dropColumn(
        'organizations',
        'clock_out_reminder_distance_unit',
      );
    }
    if (
      await queryRunner.hasColumn(
        'organizations',
        'clock_out_reminder_distance_value',
      )
    ) {
      await queryRunner.dropColumn(
        'organizations',
        'clock_out_reminder_distance_value',
      );
    }

    if (
      await queryRunner.hasColumn('organizations', 'geofence_tolerance_unit')
    ) {
      await queryRunner.query(
        `UPDATE "organizations" SET "geofence_tolerance" = ROUND("geofence_tolerance" / 3.28084)::integer WHERE "geofence_tolerance" IS NOT NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE "organizations" ALTER COLUMN "geofence_tolerance" TYPE integer USING ROUND("geofence_tolerance")::integer`,
      );
      await queryRunner.dropColumn('organizations', 'geofence_tolerance_unit');
    }
  }
}
