import {
  DECORATOR_ROLES_KEY,
  isFamilyPortalRole,
  Roles,
} from '@common/constants';
import { DECORATOR_PUBLIC_KEY } from '@common/decorators/public.decorator';
import { DECORATOR_PERMISSIONS_KEY } from '@common/decorators/permissions.decorator';
import { User } from '@modules/user/entities/user.entity';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    @InjectRepository(User) private readonly userRepository: Repository<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<Roles[]>(
      DECORATOR_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    const isPublic = this.reflector.getAllAndOverride<boolean>(
      DECORATOR_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) return true;

    if (!requiredRoles || requiredRoles.length === 0) {
      throw new ForbiddenException('Insufficient role permissions');
    }

    const requiredPermission = this.reflector.getAllAndOverride<unknown>(
      DECORATOR_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user?.id) {
      throw new ForbiddenException('Access Denied');
    }

    const userRoleInfo = await this.userRepository.findOne({
      where: { id: user.id },
      relations: ['role'],
    });

    if (!userRoleInfo || !userRoleInfo.role) {
      throw new ForbiddenException('Insufficient role permissions');
    }

    const roleSlug = userRoleInfo.role.slug as Roles;
    const systemRoles = [
      Roles.DSP,
      Roles.CARE_COORDINATOR,
      Roles.ADMIN,
      Roles.SUPERADMIN,
      Roles.FAMILY,
      Roles.RESPONSIBLE_PARTY,
    ];

    const isCustomRole = !systemRoles.includes(roleSlug);
    const familyPortalUser = isFamilyPortalRole(roleSlug);

    let roleAllowed = false;

    if (requiredRoles.includes(roleSlug)) {
      roleAllowed = true;
    } else if (
      familyPortalUser &&
      requiredRoles.some((required) => isFamilyPortalRole(required))
    ) {
      // Responsible Party may call every endpoint Family can call.
      roleAllowed = true;
    } else if (isCustomRole && requiredRoles.includes(Roles.ADMIN)) {
      // Custom roles use the same admin API surface as ADMIN; fine-grained RBAC is enforced by PermissionsGuard.
      roleAllowed = true;
    } else if (
      familyPortalUser &&
      requiredRoles.includes(Roles.ADMIN) &&
      requiredPermission
    ) {
      // Family portal roles may call admin endpoints when Roles & Permissions grants the module.
      roleAllowed = true;
    }

    if (!roleAllowed) {
      throw new ForbiddenException('Insufficient role permissions');
    }

    return true;
  }
}
