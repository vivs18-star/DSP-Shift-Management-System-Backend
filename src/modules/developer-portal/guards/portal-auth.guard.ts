import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PortalUser } from '../entities/portal-user.entity';
import {
  PORTAL_PERMISSIONS_KEY,
  PortalPermission,
  PortalRole,
  PortalUserStatus,
  portalRoleHasPermission,
} from '../developer-portal.constants';
import type { PortalRequest } from '../developer-portal.types';
import { PortalTokenService } from '../portal-token.service';

/** Requires every listed portal permission (checked by PortalAuthGuard). */
export const RequirePortalPermission = (...permissions: PortalPermission[]) =>
  SetMetadata(PORTAL_PERMISSIONS_KEY, permissions);

const extractBearer = (request: PortalRequest): string | null => {
  const raw = request.headers?.authorization;
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (typeof header !== 'string') return null;
  const [scheme, token] = header.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) return null;
  return token;
};

/**
 * Authenticates Developer Portal requests:
 * 1. Verifies the portal access token (audience, product, claim shape).
 * 2. Re-reads the account so disabled / pending users and role or org changes
 *    take effect immediately, not when the token expires.
 * 3. Enforces @RequirePortalPermission metadata against the account's role.
 */
@Injectable()
export class PortalAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(PortalUser)
    private readonly portalUserRepository: Repository<PortalUser>,
    private readonly portalTokenService: PortalTokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PortalRequest>();
    const token = extractBearer(request);
    if (!token) {
      throw new UnauthorizedException('Portal session required');
    }

    const session = this.portalTokenService.verify(token);

    const account = await this.portalUserRepository.findOne({
      where: { id: session.userId },
      select: ['id', 'email', 'role', 'status', 'orgId'],
    });
    if (!account) {
      throw new UnauthorizedException('Portal account not found');
    }
    if (account.status !== PortalUserStatus.ENABLED) {
      throw new UnauthorizedException('Portal account is not enabled');
    }
    if (account.role !== session.role) {
      throw new UnauthorizedException('Portal role changed; sign in again');
    }
    const isInternal = account.role === PortalRole.ALTIS_SYSTEM_ADMIN;
    if (!isInternal && (!account.orgId || account.orgId !== session.orgId)) {
      throw new UnauthorizedException(
        'Portal organization changed; sign in again',
      );
    }

    request.portalSession = { ...session, email: account.email };

    const required = this.reflector.getAllAndOverride<
      PortalPermission[] | undefined
    >(PORTAL_PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);
    if (required?.length) {
      const missing = required.filter(
        (permission) => !portalRoleHasPermission(account.role, permission),
      );
      if (missing.length) {
        throw new ForbiddenException(
          'You do not have permission to perform this action',
        );
      }
    }

    return true;
  }
}
