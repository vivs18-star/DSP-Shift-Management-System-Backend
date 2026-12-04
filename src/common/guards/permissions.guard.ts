import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Roles, FULL_MODULE_ACCESS_ROLE_SLUGS } from '@common/constants';
import {
  DECORATOR_PERMISSIONS_KEY,
  RequiredPermission,
} from '@common/decorators/permissions.decorator';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    @InjectRepository(RolePermission)
    private readonly permissionRepository: Repository<RolePermission>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<RequiredPermission>(
      DECORATOR_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!required) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user?.id) {
      throw new ForbiddenException('Access Denied');
    }

    if (user.role === Roles.SUPERADMIN) {
      return true;
    }

    const userInfo = await this.userRepository.findOne({
      where: { id: user.id },
      relations: ['role'],
    });

    if (!userInfo?.role) {
      throw new ForbiddenException(
        'You do not have permission to perform this action',
      );
    }

    // RBAC policy: SuperAdmin bypasses module checks; all other roles use the matrix.
    if (
      FULL_MODULE_ACCESS_ROLE_SLUGS.includes(
        userInfo.role.slug as (typeof FULL_MODULE_ACCESS_ROLE_SLUGS)[number],
      )
    ) {
      return true;
    }

    const modules = Array.isArray(required.module)
      ? required.module
      : [required.module];

    const actions = Array.isArray(required.action)
      ? required.action
      : [required.action];

    for (const mod of modules) {
      const permission = await this.permissionRepository.findOne({
        where: { roleId: userInfo.role.id, module: mod },
      });
      if (permission && actions.some((action) => Boolean(permission[action]))) {
        return true;
      }
    }

    throw new ForbiddenException(
      'You do not have permission to perform this action',
    );
  }
}
