import { DataSource, Repository } from 'typeorm';
import { Seeder } from './seeder.interface';
import { SeederLogger } from '.';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import {
  Roles,
  RbacModule,
  UserRoleSlugs,
  RoleCategory,
} from '@common/constants';

/** Modules seeded here when missing (instead of one-off RBAC migrations). */
const SEEDED_RBAC_MODULES: RbacModule[] = [
  RbacModule.AI_ANALYTICS,
  RbacModule.HUMAN_REVIEW,
];

export class RoleSeeder implements Seeder {
  name = 'RoleSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      SeederLogger.log('Checking and seeding roles...');
      const roleRepository = queryRunner.manager.getRepository(Role);
      const permissionRepository =
        queryRunner.manager.getRepository(RolePermission);

      // Define the roles we MUST have
      const requiredRoles = [
        { name: 'SuperAdmin', slug: UserRoleSlugs[Roles.SUPERADMIN] },
        { name: 'Admin', slug: UserRoleSlugs[Roles.ADMIN] },
        {
          name: 'Care Coordinator',
          slug: UserRoleSlugs[Roles.CARE_COORDINATOR],
        },
        { name: 'DSP', slug: UserRoleSlugs[Roles.DSP] },
        { name: 'Family', slug: UserRoleSlugs[Roles.FAMILY] },
        {
          name: 'Designated Representative',
          slug: UserRoleSlugs[Roles.RESPONSIBLE_PARTY],
        },
        { name: 'Client', slug: 'CLIENT' },
      ];

      let rolesAdded = false;
      for (const roleData of requiredRoles) {
        const existingRole = await roleRepository.findOne({
          where: { slug: roleData.slug },
        });

        if (!existingRole) {
          await roleRepository.save({
            ...roleData,
            isSystem: true,
            category: RoleCategory.SYSTEM,
          });
          SeederLogger.log(`✅ Added missing role: ${roleData.name}`);
          rolesAdded = true;
        } else {
          const needsUpdate =
            !existingRole.isSystem ||
            existingRole.category !== RoleCategory.SYSTEM ||
            existingRole.name !== roleData.name;
          if (needsUpdate) {
            await roleRepository.update(
              { id: existingRole.id },
              {
                isSystem: true,
                category: RoleCategory.SYSTEM,
                name: roleData.name,
              },
            );
            SeederLogger.log(
              `✅ Updated system flags for existing role: ${roleData.name}`,
            );
            rolesAdded = true;
          }
        }
      }

      if (!rolesAdded) {
        SeederLogger.log(
          'All required roles already exist, skipping creation...',
        );
      }

      await this.seedRbacModules(permissionRepository, roleRepository);

      await queryRunner.commitTransaction();

      SeederLogger.log('Roles seeded successfully!');
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding roles:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Idempotently ensure RBAC permission rows exist for seeded modules.
   * Admin/SuperAdmin receive full access; other roles default to deny.
   */
  private async seedRbacModules(
    permissionRepository: Repository<RolePermission>,
    roleRepository: Repository<Role>,
  ): Promise<void> {
    if (SEEDED_RBAC_MODULES.length === 0) return;

    const roles = await roleRepository.find();
    let permissionsAdded = 0;

    for (const role of roles) {
      for (const mod of SEEDED_RBAC_MODULES) {
        const existing = await permissionRepository.findOne({
          where: { roleId: role.id, module: mod },
        });
        if (existing) continue;

        let canView = false;
        let canCreate = false;
        let canEdit = false;
        let canDelete = false;

        if (
          role.slug === UserRoleSlugs[Roles.SUPERADMIN] ||
          role.slug === UserRoleSlugs[Roles.ADMIN]
        ) {
          canView = canCreate = canEdit = canDelete = true;
        }

        await permissionRepository.save({
          roleId: role.id,
          module: mod,
          canView,
          canCreate,
          canEdit,
          canDelete,
        });
        permissionsAdded += 1;
        SeederLogger.log(`✅ Added ${mod} permission for role ${role.slug}`);
      }
    }

    if (permissionsAdded === 0) {
      SeederLogger.log(
        'RBAC module permissions already present; no changes needed.',
      );
    }
  }
}
