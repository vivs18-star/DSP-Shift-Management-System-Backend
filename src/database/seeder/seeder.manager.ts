import { OrgUsersSeeder } from './org-user.seeder';
import { OrganizationSeeder } from './organization.seeder';
import { RoleSeeder } from './role.seeder';
import { SuperAdminSeeder } from './super-admin.seeder';
import { UserSeeder } from './user.seeder';
import { RoleNotificationEmailSeeder } from './role-notification-email.seeder';
import { ClientFileTypesSeeder } from './client-file-types.seeder';
import { TechnicalSupportGroupSeeder } from './technical-support-group.seeder';
import { DashboardDemoSeeder } from './dashboard-demo.seeder';
import { EmergencyPlanSeeder } from './emergency-plan.seeder';
import { LocationReferenceSeeder } from './location-reference.seeder';
import { UnityAdminClientSeeder } from './unity-admin-client.seeder';
import { AltisSystemAdminSeeder } from './altis-system-admin.seeder';
import { SeederLogger } from '.';
import { Seeder } from './seeder.interface';
import AppDataSource from '@config/type-orm/type-orm.config';

export class SeederManager {
  private seeders: Seeder[];

  constructor() {
    this.seeders = [
      new RoleSeeder(),
      new SuperAdminSeeder(),
      new UserSeeder(),
      new OrganizationSeeder(),
      new ClientFileTypesSeeder(),
      new OrgUsersSeeder(),
      new UnityAdminClientSeeder(),
      new RoleNotificationEmailSeeder(),
      new TechnicalSupportGroupSeeder(),
      new AltisSystemAdminSeeder(),
    ];
  }

  getSeederByName(seederName: string): Seeder | undefined {
    const allSeeders: Seeder[] = [
      ...this.seeders,
      new DashboardDemoSeeder(),
      new EmergencyPlanSeeder(),
      new LocationReferenceSeeder(),
    ];
    return allSeeders.find((s) => s.constructor.name === seederName);
  }

  async runAll(): Promise<void> {
    try {
      SeederLogger.log('Starting database seeding...');

      if (!AppDataSource.isInitialized) {
        await AppDataSource.initialize();
      }
      SeederLogger.log('Database connection established.');

      // Run all seeders
      for (const seeder of this.seeders) {
        await seeder.run(AppDataSource);
      }

      SeederLogger.log('All seeders completed successfully!');
    } catch (error) {
      SeederLogger.error('Seeding failed:', error);
      throw error;
    } finally {
      if (AppDataSource.isInitialized) {
        await AppDataSource.destroy();
      }
    }
  }

  async runSpecific(seederName: string): Promise<void> {
    try {
      SeederLogger.log(`Running ${seederName} seeder...`);

      if (!AppDataSource.isInitialized) {
        await AppDataSource.initialize();
      }

      SeederLogger.log('Database connection established.');

      const seeder = this.getSeederByName(seederName);

      if (!seeder) {
        throw new Error(`Seeder ${seederName} not found`);
      }

      await seeder.run(AppDataSource);
      SeederLogger.log(`${seederName} completed successfully!`);
    } catch (error) {
      SeederLogger.error('Seeding failed:', error);
      throw error;
    } finally {
      if (AppDataSource.isInitialized) {
        await AppDataSource.destroy();
      }
    }
  }
}
