import bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import {
  getSeededSuperAdminEmail,
  Roles,
  UserRoleSlugs,
  UserStatus,
} from '@common/constants';
import { Role } from '@modules/roles/entities/role.entity';
import { User } from '@modules/user/entities/user.entity';
import { SeederLogger } from '.';
import { Seeder } from './seeder.interface';

const MIN_SEED_PASSWORD_LENGTH = 8;

async function hashSeedPassword(plain: string): Promise<string> {
  if (plain.length < MIN_SEED_PASSWORD_LENGTH) {
    throw new Error(
      `SuperAdminSeeder: SUPER_ADMIN_PASSWORD must be at least ${MIN_SEED_PASSWORD_LENGTH} characters`,
    );
  }
  return bcrypt.hash(plain, 10);
}

/**
 * Ensures the locked primary Super Admin account exists (email from SUPER_ADMIN_EMAIL,
 * default riley@503cm.com unless SUPER_ADMIN_EMAIL is set) with password from SUPER_ADMIN_PASSWORD.
 */
export class SuperAdminSeeder implements Seeder {
  name = 'SuperAdminSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const plainPassword = process.env.SUPER_ADMIN_PASSWORD?.trim();
    if (!plainPassword) {
      throw new Error(
        'SuperAdminSeeder: SUPER_ADMIN_PASSWORD is required in the environment',
      );
    }

    const email = getSeededSuperAdminEmail();
    const passwordHash = await hashSeedPassword(plainPassword);

    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      SeederLogger.log(`Seeding locked Super Admin (${email})...`);

      const roleRepository = queryRunner.manager.getRepository(Role);
      const userRepository = queryRunner.manager.getRepository(User);

      const superAdminRole = await roleRepository.findOne({
        where: { slug: UserRoleSlugs[Roles.SUPERADMIN] },
      });

      if (!superAdminRole) {
        throw new Error(
          'SuperAdminSeeder: SUPERADMIN role not found — run RoleSeeder first',
        );
      }

      const existing = await userRepository.findOne({
        where: { email },
      });

      if (!existing) {
        await userRepository.save({
          firstName: 'Super',
          lastName: 'Admin',
          email,
          roleId: superAdminRole.id,
          status: UserStatus.ACTIVE,
          phone: '+1-503-000-0000',
          password: passwordHash,
        });
        SeederLogger.log(`✅ Created locked Super Admin: ${email}`);
      } else {
        await userRepository.update(existing.id, {
          roleId: superAdminRole.id,
          status: UserStatus.ACTIVE,
          password: passwordHash,
        });
        SeederLogger.log(
          `✅ Synced locked Super Admin (role + password): ${email}`,
        );
      }

      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding Super Admin:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
