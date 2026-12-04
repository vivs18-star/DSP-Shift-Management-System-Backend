import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role } from './entities/role.entity';
import { RolePermission } from './entities/role-permission.entity';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpsertPermissionsDto } from './dto/upsert-permissions.dto';
import { CreateNotificationEmailDto } from './dto/create-notification-email.dto';
import { UpdateNotificationEmailDto } from './dto/update-notification-email.dto';
import {
  RbacModule,
  RoleCategory,
  Roles,
  SYSTEM_ROLE_SLUGS,
} from '@common/constants';
import { User } from '@modules/user/entities/user.entity';
import { MailService } from '@shared/mail/mail.service';
import { RoleNotificationEmail } from './entities/role-notification-email.entity';
import { RolePermissionHistory } from './entities/role-permission-history.entity';

@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(RolePermission)
    private readonly permissionRepository: Repository<RolePermission>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(RoleNotificationEmail)
    private readonly notificationEmailRepository: Repository<RoleNotificationEmail>,
    @InjectRepository(RolePermissionHistory)
    private readonly historyRepository: Repository<RolePermissionHistory>,
    private readonly mailService: MailService,
  ) {}

  /** True when DB flag is set or slug matches a canonical system role (fixes envs where is_system was never backfilled). */
  private effectiveIsSystem(role: Role): boolean {
    if (role.isSystem) return true;
    const slug = (role.slug || '').trim().toUpperCase();
    return (SYSTEM_ROLE_SLUGS as readonly string[]).includes(slug);
  }

  /** Normalize isSystem on the entity for API consumers (read paths only; avoids persisting unless save() is called). */
  private applySystemFlag(role: Role): Role {
    role.isSystem = this.effectiveIsSystem(role);
    return role;
  }

  private isSuperAdminActor(user: {
    role?: string;
    is_seeded_superadmin?: boolean;
  }): boolean {
    return (
      user?.role === (Roles.SUPERADMIN as string) ||
      user?.is_seeded_superadmin === true
    );
  }

  private static readonly PERMISSION_FLAG_KEYS = [
    'canView',
    'canCreate',
    'canEdit',
    'canDelete',
  ] as const;

  /** Ensures non–SuperAdmin actors cannot edit their own role or grant permissions they lack. */
  private async assertActorMayApplyPermissionChanges(
    user: {
      role?: string;
      role_id?: string;
      is_seeded_superadmin?: boolean;
    },
    targetRoleId: string,
    dto: UpsertPermissionsDto,
    beforeMap: Map<
      string,
      {
        canView: boolean;
        canCreate: boolean;
        canEdit: boolean;
        canDelete: boolean;
      }
    >,
  ): Promise<void> {
    if (this.isSuperAdminActor(user)) {
      return;
    }

    const actorRoleId = user?.role_id;
    if (!actorRoleId) {
      throw new ForbiddenException('Unable to determine your role');
    }

    if (actorRoleId === targetRoleId) {
      throw new ForbiddenException(
        'You cannot modify permissions for your own role',
      );
    }

    const actorPermissions = await this.permissionRepository.find({
      where: { roleId: actorRoleId },
    });

    const actorMap = new Map<
      string,
      {
        canView: boolean;
        canCreate: boolean;
        canEdit: boolean;
        canDelete: boolean;
      }
    >();

    for (const p of actorPermissions) {
      actorMap.set(p.module, {
        canView: !!p.canView,
        canCreate: !!p.canCreate,
        canEdit: !!p.canEdit,
        canDelete: !!p.canDelete,
      });
    }

    const emptyFlags = {
      canView: false,
      canCreate: false,
      canEdit: false,
      canDelete: false,
    };

    for (const perm of dto.permissions) {
      const before = beforeMap.get(perm.module) ?? emptyFlags;
      const actor = actorMap.get(perm.module) ?? emptyFlags;

      for (const key of RolesService.PERMISSION_FLAG_KEYS) {
        const requested = perm[key] ?? before[key];
        if (requested === before[key]) {
          continue;
        }
        if (!actor[key]) {
          throw new ForbiddenException(
            `You cannot modify ${key} on ${perm.module} because your role does not include that permission`,
          );
        }
      }
    }
  }

  // =================== ROLE CRUD ===================

  async findAll(): Promise<Role[]> {
    const roles = await this.roleRepository.find({
      relations: ['permissions'],
      order: { createdAt: 'ASC' },
    });
    roles.forEach((r) => this.applySystemFlag(r));
    return roles;
  }

  async findOne(id: string): Promise<Role> {
    const role = await this.roleRepository.findOne({
      where: { id },
      relations: ['permissions'],
    });
    if (!role) throw new NotFoundException('Role not found');
    return this.applySystemFlag(role);
  }

  async findOneBySlug(slug: string): Promise<Role | null> {
    const role = await this.roleRepository.findOne({
      where: { slug },
      relations: ['permissions'],
    });
    return role ? this.applySystemFlag(role) : null;
  }

  async create(createRoleDto: CreateRoleDto): Promise<Role> {
    const { name, category } = createRoleDto;

    // Defensive slug generation - ensures we always have a valid uppercase slug
    const slug = name
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    // Check for existing role with same name or slug to avoid 500 database errors
    const existingRole = await this.roleRepository.findOne({
      where: [{ name }, { slug }],
    });

    if (existingRole) {
      throw new ConflictException(
        `Role with name "${name}" or slug "${slug}" already exists`,
      );
    }

    try {
      const role = this.roleRepository.create({
        name,
        slug,
        isSystem: false,
        category: category ?? RoleCategory.EMPLOYEE,
      });

      const savedRole = await this.roleRepository.save(role);

      // Automatically seed empty permissions for all existing modules for the new role
      const modules = Object.values(RbacModule);
      const permissions = modules.map((module) =>
        this.permissionRepository.create({
          roleId: savedRole.id,
          module,
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
        }),
      );

      await this.permissionRepository.save(permissions);

      return this.findOne(savedRole.id);
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      throw new InternalServerErrorException('Failed to create role');
    }
  }

  async update(id: string, dto: UpdateRoleDto, user: any): Promise<Role> {
    const role = await this.findOne(id);
    const requesterRole = user.role;
    const isSuperAdmin = requesterRole === (Roles.SUPERADMIN as string);

    // Name changes: custom (non-system) roles only; SuperAdmin or built-in Admin
    if (dto.name && dto.name !== role.name) {
      if (this.effectiveIsSystem(role)) {
        throw new ForbiddenException('System role names cannot be modified');
      }
      if (!isSuperAdmin && requesterRole !== (Roles.ADMIN as string)) {
        throw new ForbiddenException(
          'Only SuperAdmin or Admin can rename custom roles',
        );
      }
      const duplicate = await this.roleRepository.findOne({
        where: { name: dto.name },
      });
      if (duplicate) throw new ConflictException('Role name already in use');
      role.name = dto.name.trim();
    }

    // Non-SuperAdmin cannot edit ANY system role (DSPs, Admin, etc.)
    if (!isSuperAdmin && this.effectiveIsSystem(role)) {
      throw new ForbiddenException('Only SuperAdmin can modify system roles');
    }

    if (dto.category !== undefined) {
      if (this.effectiveIsSystem(role)) {
        throw new BadRequestException(
          'Cannot change category of a system role',
        );
      }
      role.category = dto.category;
    }

    await this.roleRepository.save(role);
    return this.findOne(id);
  }

  async remove(id: string): Promise<void> {
    const role = await this.findOne(id);

    if (this.effectiveIsSystem(role)) {
      throw new ForbiddenException('System roles cannot be deleted');
    }

    // Check if any users are assigned this role
    const usersWithRole = await this.roleRepository
      .createQueryBuilder('role')
      .leftJoinAndSelect('role.users', 'user')
      .where('role.id = :id', { id })
      .getOne();

    if (usersWithRole?.users && usersWithRole.users.length > 0) {
      throw new ConflictException(
        `Cannot delete role: ${usersWithRole.users.length} user(s) are assigned to it`,
      );
    }

    await this.roleRepository.remove(role);
  }

  // =================== PERMISSIONS ===================

  async getPermissions(roleId: string): Promise<RolePermission[]> {
    // findOne already eagerly loads permissions via relations: ['permissions'] — no second query needed
    const role = await this.findOne(roleId);
    return [...(role.permissions ?? [])].sort((a, b) =>
      a.module.localeCompare(b.module),
    );
  }

  async upsertPermissions(
    roleId: string,
    dto: UpsertPermissionsDto,
    user: any,
  ): Promise<RolePermission[]> {
    const targetRole = await this.findOne(roleId);
    const requesterRole = user.role; // Assuming user.role is the slug as per current auth setup

    // 1. SuperAdmin, DSP, and Care Coordinator permissions are immutable
    if (
      targetRole.slug === (Roles.SUPERADMIN as string) ||
      targetRole.slug === (Roles.DSP as string) ||
      targetRole.slug === (Roles.CARE_COORDINATOR as string)
    ) {
      throw new ForbiddenException(
        `${targetRole.name} permissions are fixed and cannot be modified`,
      );
    }

    // 2. Access Control Logic: Admin can only edit non-system roles
    if (requesterRole !== Roles.SUPERADMIN) {
      if (this.effectiveIsSystem(targetRole)) {
        throw new ForbiddenException(
          `You do not have permission to modify system role: ${targetRole.name}`,
        );
      }
    }

    // Fetch existing permissions to compare 'before' state (clone primitives to avoid reference mutation)
    const beforePermissions = await this.permissionRepository.find({
      where: { roleId: targetRole.id },
    });

    const beforeMap = new Map<
      string,
      {
        canView: boolean;
        canCreate: boolean;
        canEdit: boolean;
        canDelete: boolean;
      }
    >();

    for (const p of beforePermissions) {
      beforeMap.set(p.module, {
        canView: !!p.canView,
        canCreate: !!p.canCreate,
        canEdit: !!p.canEdit,
        canDelete: !!p.canDelete,
      });
    }

    const actor = {
      role: typeof user?.role === 'string' ? user.role : undefined,
      role_id: typeof user?.role_id === 'string' ? user.role_id : undefined,
      is_seeded_superadmin:
        user?.is_seeded_superadmin === true ? true : undefined,
    };

    await this.assertActorMayApplyPermissionChanges(
      actor,
      targetRole.id,
      dto,
      beforeMap,
    );

    for (const perm of dto.permissions) {
      const existing = await this.permissionRepository.findOne({
        where: { roleId: targetRole.id, module: perm.module },
      });

      if (existing) {
        existing.canView = perm.canView ?? existing.canView;
        existing.canCreate = perm.canCreate ?? existing.canCreate;
        existing.canEdit = perm.canEdit ?? existing.canEdit;
        existing.canDelete = perm.canDelete ?? existing.canDelete;
        await this.permissionRepository.save(existing);
      } else {
        await this.permissionRepository.save(
          this.permissionRepository.create({
            roleId: targetRole.id,
            module: perm.module,
            canView: perm.canView ?? false,
            canCreate: perm.canCreate ?? false,
            canEdit: perm.canEdit ?? false,
            canDelete: perm.canDelete ?? false,
          }),
        );
      }
    }

    const afterPermissions = await this.permissionRepository.find({
      where: { roleId: targetRole.id },
    });

    // Record history entries to database
    const historyEntries: RolePermissionHistory[] = [];
    const changedById = user?.id || user?.sub || null;

    for (const after of afterPermissions) {
      const before = beforeMap.get(after.module);

      // Check canView
      const viewBefore = before ? before.canView : false;
      const viewAfter = after.canView;
      if (viewBefore !== viewAfter) {
        historyEntries.push(
          this.historyRepository.create({
            roleId: targetRole.id,
            module: after.module,
            permissionType: 'canView',
            beforeValue: viewBefore,
            afterValue: viewAfter,
            changedById,
          }),
        );
      }

      // Check canCreate
      const createBefore = before ? before.canCreate : false;
      const createAfter = after.canCreate;
      if (createBefore !== createAfter) {
        historyEntries.push(
          this.historyRepository.create({
            roleId: targetRole.id,
            module: after.module,
            permissionType: 'canCreate',
            beforeValue: createBefore,
            afterValue: createAfter,
            changedById,
          }),
        );
      }

      // Check canEdit
      const editBefore = before ? before.canEdit : false;
      const editAfter = after.canEdit;
      if (editBefore !== editAfter) {
        historyEntries.push(
          this.historyRepository.create({
            roleId: targetRole.id,
            module: after.module,
            permissionType: 'canEdit',
            beforeValue: editBefore,
            afterValue: editAfter,
            changedById,
          }),
        );
      }

      // Check canDelete
      const deleteBefore = before ? before.canDelete : false;
      const deleteAfter = after.canDelete;
      if (deleteBefore !== deleteAfter) {
        historyEntries.push(
          this.historyRepository.create({
            roleId: targetRole.id,
            module: after.module,
            permissionType: 'canDelete',
            beforeValue: deleteBefore,
            afterValue: deleteAfter,
            changedById,
          }),
        );
      }
    }

    if (historyEntries.length > 0) {
      await this.historyRepository.save(historyEntries);
    }

    await this.syncFamilyPortalPermissionTwin(targetRole);

    return afterPermissions;
  }

  /**
   * Family and Responsible Party stay on one matrix. Saving either role
   * copies every module flag onto the other.
   */
  private async syncFamilyPortalPermissionTwin(
    sourceRole: Role,
  ): Promise<void> {
    const sourceSlug = (sourceRole.slug || '').trim().toUpperCase();
    const twinSlug =
      sourceSlug === (Roles.FAMILY as string)
        ? Roles.RESPONSIBLE_PARTY
        : sourceSlug === (Roles.RESPONSIBLE_PARTY as string)
          ? Roles.FAMILY
          : null;
    if (!twinSlug) return;

    const twin = await this.roleRepository.findOne({
      where: { slug: twinSlug },
    });
    if (!twin) return;

    const sourcePerms = await this.permissionRepository.find({
      where: { roleId: sourceRole.id },
    });
    const twinPerms = await this.permissionRepository.find({
      where: { roleId: twin.id },
    });
    const twinByModule = new Map(twinPerms.map((perm) => [perm.module, perm]));
    const sourceModules = new Set(sourcePerms.map((perm) => perm.module));

    for (const perm of sourcePerms) {
      const existing = twinByModule.get(perm.module);
      if (existing) {
        existing.canView = perm.canView;
        existing.canCreate = perm.canCreate;
        existing.canEdit = perm.canEdit;
        existing.canDelete = perm.canDelete;
        await this.permissionRepository.save(existing);
        continue;
      }
      await this.permissionRepository.save(
        this.permissionRepository.create({
          roleId: twin.id,
          module: perm.module,
          canView: perm.canView,
          canCreate: perm.canCreate,
          canEdit: perm.canEdit,
          canDelete: perm.canDelete,
        }),
      );
    }

    for (const twinPerm of twinPerms) {
      if (sourceModules.has(twinPerm.module)) continue;
      twinPerm.canView = false;
      twinPerm.canCreate = false;
      twinPerm.canEdit = false;
      twinPerm.canDelete = false;
      await this.permissionRepository.save(twinPerm);
    }
  }

  // =================== PERMISSION LOOKUP (for guards) ===================

  async getPermissionForRole(
    roleId: string,
    module: string,
  ): Promise<RolePermission | null> {
    return this.permissionRepository.findOne({
      where: { roleId, module },
    });
  }

  // =================== ROLE NOTIFICATION EMAILS CRUD ===================

  async findAllNotificationEmails(): Promise<RoleNotificationEmail[]> {
    return this.notificationEmailRepository.find({
      order: { createdAt: 'DESC' },
    });
  }

  async createNotificationEmail(
    dto: CreateNotificationEmailDto,
  ): Promise<RoleNotificationEmail> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.notificationEmailRepository.findOne({
      where: { email },
    });

    if (existing) {
      throw new ConflictException(
        `Notification email "${dto.email}" already exists`,
      );
    }

    const newEmail = this.notificationEmailRepository.create({
      email,
      name: dto.name.trim(),
      isActive: dto.isActive !== undefined ? dto.isActive : true,
    });

    return this.notificationEmailRepository.save(newEmail);
  }

  async updateNotificationEmail(
    id: string,
    dto: UpdateNotificationEmailDto,
  ): Promise<RoleNotificationEmail> {
    const entity = await this.notificationEmailRepository.findOne({
      where: { id },
    });

    if (!entity) {
      throw new NotFoundException('Notification email record not found');
    }

    if (dto.email) {
      const email = dto.email.trim().toLowerCase();
      if (email !== entity.email) {
        const existing = await this.notificationEmailRepository.findOne({
          where: { email },
        });
        if (existing) {
          throw new ConflictException(
            `Notification email "${dto.email}" is already in use by another record`,
          );
        }
        entity.email = email;
      }
    }

    if (dto.name !== undefined) {
      entity.name = dto.name.trim();
    }

    if (dto.isActive !== undefined) {
      entity.isActive = dto.isActive;
    }

    return this.notificationEmailRepository.save(entity);
  }

  async removeNotificationEmail(id: string): Promise<void> {
    const entity = await this.notificationEmailRepository.findOne({
      where: { id },
    });

    if (!entity) {
      throw new NotFoundException('Notification email record not found');
    }

    await this.notificationEmailRepository.remove(entity);
  }
}
