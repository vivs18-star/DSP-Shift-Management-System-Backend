import { DataSource } from 'typeorm';
import { Seeder } from './seeder.interface';
import bcrypt from 'bcrypt';
import { SeederLogger } from '.';
import { Role } from '@modules/roles/entities/role.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  Roles,
  SEEDED_SUPERADMIN_EMAIL,
  UserRoleSlugs,
  UserStatus,
} from '@common/constants';

interface SeedUserData {
  firstName: string;
  lastName: string;
  email: string;
  roleId: string;
  status: UserStatus;
  phone: string;
  password: string;
  createdBy?: string;
}

const MIN_SEED_PASSWORD_LENGTH = 8;

async function hashSeedPassword(plain: string, label: string): Promise<string> {
  if (plain.length < MIN_SEED_PASSWORD_LENGTH) {
    throw new Error(
      `Seeder: ${label} password must be at least ${MIN_SEED_PASSWORD_LENGTH} characters`,
    );
  }
  return bcrypt.hash(plain, 10);
}

export class UserSeeder implements Seeder {
  name = 'UserSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      SeederLogger.log('Checking and seeding users...');
      const roleRepository = queryRunner.manager.getRepository(Role);
      const userRepository = queryRunner.manager.getRepository(User);

      const superAdminRole = await roleRepository.findOne({
        where: { slug: UserRoleSlugs[Roles.SUPERADMIN] },
      });
      const adminRole = await roleRepository.findOne({
        where: { slug: UserRoleSlugs[Roles.ADMIN] },
      });
      const dspRole = await roleRepository.findOne({
        where: { slug: UserRoleSlugs[Roles.DSP] },
      });

      if (!superAdminRole || !adminRole || !dspRole) {
        SeederLogger.error(
          'Required roles not found, skipping users seeding...',
        );
        return;
      }

      const requiredUsers: SeedUserData[] = [
        {
          firstName: 'Super',
          lastName: 'Admin',
          email: SEEDED_SUPERADMIN_EMAIL,
          roleId: superAdminRole.id,
          status: UserStatus.ACTIVE,
          phone: '+1-123-456-7890',
          password: await hashSeedPassword('SuperAdmin@123', 'SuperAdmin'),
        },
        {
          firstName: 'Admin',
          lastName: 'User',
          email: 'admin@503cm.com',
          roleId: adminRole.id,
          status: UserStatus.ACTIVE,
          phone: '+1-123-456-7891',
          password: await hashSeedPassword('Admin@123', 'Admin'),
        },
        {
          firstName: 'DSP',
          lastName: 'User',
          email: 'dsp@503cm.com',
          roleId: dspRole.id,
          status: UserStatus.ACTIVE,
          phone: '+1-123-456-7892',
          password: await hashSeedPassword('DSP@1234', 'DSP'),
        },
      ];

      let superAdminUserId: string | null = null;

      for (const userData of requiredUsers) {
        const existingUser = await userRepository.findOne({
          where: { email: userData.email },
        });

        const userToCreate = { ...userData };
        if (userData.email === 'dsp@503cm.com' && superAdminUserId) {
          userToCreate.createdBy = superAdminUserId;
        }

        if (!existingUser) {
          const savedUser = await userRepository.save(userToCreate);
          SeederLogger.log(`✅ Added missing user: ${userData.email}`);

          if (userData.email === SEEDED_SUPERADMIN_EMAIL) {
            superAdminUserId = savedUser.id;
          }
          continue;
        }

        const updateData: Partial<User> = {
          firstName: userData.firstName,
          lastName: userData.lastName,
          roleId: userData.roleId,
          status: userData.status,
          phone: userData.phone,
          password: userData.password,
        };

        if (
          userData.email === 'dsp@503cm.com' &&
          !existingUser.createdBy &&
          superAdminUserId
        ) {
          updateData.createdBy = superAdminUserId;
        }

        if (userData.email === SEEDED_SUPERADMIN_EMAIL) {
          superAdminUserId = existingUser.id;
        }

        await userRepository.update(existingUser.id, updateData);
        SeederLogger.log(
          `✅ Synced seeded user (profile + password): ${userData.email}`,
        );
      }

      await queryRunner.commitTransaction();

      SeederLogger.log('Users seeded successfully!');
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding users:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
