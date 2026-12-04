import bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { normalizeEmail } from '@helper/commonHelper';
import { PortalUser } from '@modules/developer-portal/entities/portal-user.entity';
import {
  PortalRole,
  PortalUserStatus,
} from '@modules/developer-portal/developer-portal.constants';
import { SeederLogger } from '.';
import { Seeder } from './seeder.interface';

const MIN_PASSWORD_LENGTH = 12;

/**
 * Seeds the initial Altis System Administrator for the Developer Portal.
 * Optional: runs only when PORTAL_ADMIN_EMAIL and PORTAL_ADMIN_PASSWORD are set,
 * so existing environments keep seeding unchanged. Never overwrites an
 * existing account's password.
 */
export class AltisSystemAdminSeeder implements Seeder {
  name = 'AltisSystemAdminSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const email = normalizeEmail(process.env.PORTAL_ADMIN_EMAIL);
    const password = process.env.PORTAL_ADMIN_PASSWORD?.trim();
    if (!email || !password) {
      SeederLogger.log(
        'AltisSystemAdminSeeder: PORTAL_ADMIN_EMAIL / PORTAL_ADMIN_PASSWORD not set, skipping',
      );
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(
        `AltisSystemAdminSeeder: PORTAL_ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`,
      );
    }

    const repository = dataSource.getRepository(PortalUser);
    const existing = await repository.findOne({
      where: { email },
      select: ['id'],
    });
    if (existing) {
      await repository.update(existing.id, {
        role: PortalRole.ALTIS_SYSTEM_ADMIN,
        status: PortalUserStatus.ENABLED,
        orgId: null,
      });
      SeederLogger.log(`✅ Synced Altis System Administrator role: ${email}`);
      return;
    }

    await repository.save(
      repository.create({
        email,
        passwordHash: await bcrypt.hash(password, 10),
        firstName: 'Altis',
        lastName: 'Admin',
        role: PortalRole.ALTIS_SYSTEM_ADMIN,
        status: PortalUserStatus.ENABLED,
        orgId: null,
      }),
    );
    SeederLogger.log(`✅ Created Altis System Administrator: ${email}`);
  }
}
