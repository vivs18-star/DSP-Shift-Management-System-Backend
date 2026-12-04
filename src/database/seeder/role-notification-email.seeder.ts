import { DataSource } from 'typeorm';
import { Seeder } from './seeder.interface';
import { SeederLogger } from '.';
import { RoleNotificationEmail } from '@modules/roles/entities/role-notification-email.entity';

export class RoleNotificationEmailSeeder implements Seeder {
  name = 'RoleNotificationEmailSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      SeederLogger.log('Checking and seeding role notification emails...');
      const emailRepository = queryRunner.manager.getRepository(
        RoleNotificationEmail,
      );

      const requiredEmails = [
        { email: 'Nathan@503cm.com', name: 'Nathan' },
        { email: 'Rjunkin@503cm.com', name: 'Rjunkin' },
        { email: 'Caiden@503cm.com', name: 'Caiden' },
        { email: 'Lari@503cm.com', name: 'Lari' },
      ];

      let emailsAdded = false;
      for (const emailData of requiredEmails) {
        const existing = await emailRepository.findOne({
          where: { email: emailData.email },
        });

        if (!existing) {
          await emailRepository.save({
            ...emailData,
            isActive: true,
          });
          SeederLogger.log(
            `✅ Added missing notification email: ${emailData.email}`,
          );
          emailsAdded = true;
        }
      }

      if (!emailsAdded) {
        SeederLogger.log(
          'All required notification emails already exist, skipping creation...',
        );
      }
      await queryRunner.commitTransaction();
      SeederLogger.log('Notification emails seeded successfully!');
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding notification emails:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
