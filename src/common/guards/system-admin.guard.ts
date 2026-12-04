import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Roles } from '@common/constants';
import { User } from '@modules/user/entities/user.entity';

/**
 * Restricts access to SUPERADMIN and the built-in ADMIN role only.
 * Custom roles (even though RolesGuard treats them as ADMIN) are denied.
 */
@Injectable()
export class SystemAdminGuard implements CanActivate {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user?.id) {
      throw new ForbiddenException('Access Denied');
    }

    const userInfo = await this.userRepository.findOne({
      where: { id: user.id },
      relations: ['role'],
    });

    if (!userInfo?.role) {
      throw new ForbiddenException('Access Denied');
    }

    const slug = userInfo.role.slug;
    if (
      slug === (Roles.SUPERADMIN as string) ||
      slug === (Roles.ADMIN as string)
    ) {
      return true;
    }

    throw new ForbiddenException(
      'You do not have permission to access this resource',
    );
  }
}
