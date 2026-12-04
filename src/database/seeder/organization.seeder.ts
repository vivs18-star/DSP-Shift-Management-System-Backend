import { DataSource } from 'typeorm';
import { Seeder } from './seeder.interface';
import { SeederLogger } from '.';
import { Organization } from '@modules/organization/entities/organization.entity';
import { DEFAULT_ORGANIZATION_NAME } from '@common/constants';

export class OrganizationSeeder implements Seeder {
  name = 'OrganizationSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      SeederLogger.log('Seeding organizations...');

      const organizationRepository =
        queryRunner.manager.getRepository(Organization);
      const organizationCount = await organizationRepository.count();

      if (organizationCount > 0) {
        SeederLogger.log('Organizations already exist, skipping creation...');
        await queryRunner.rollbackTransaction();
        return;
      }

      const defaultOrganization = [
        {
          name: DEFAULT_ORGANIZATION_NAME,
          geofenceTolerance: 328.084,
          geofenceToleranceUnit: 'FEET',
          dataRetention: 7,
          clockOutReminderDistanceValue: 0.5,
          clockOutReminderDistanceUnit: 'MILES',
          clockOutReminderHours: 8,
          completedShiftsLockValue: 24,
          completedShiftsLockUnit: 'HOURS',
        },
      ];
      await organizationRepository.save(defaultOrganization);
      await queryRunner.commitTransaction();

      SeederLogger.log('Organizations seeded successfully!');
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding organizations:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
