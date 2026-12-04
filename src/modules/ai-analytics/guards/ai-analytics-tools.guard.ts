import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Roles } from '@common/constants';
import {
  DECORATOR_PERMISSIONS_KEY,
  RequiredPermission,
} from '@common/decorators/permissions.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { safeCompareSecret } from '@common/utils/safe-compare.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  AiAnalyticsPrincipalService,
  AI_PRINCIPAL_HEADER,
  ANALYTICS_TOOLS_INVOKE_CAPABILITY,
  type AiServerPrincipal,
} from '../ai-analytics-principal.service';

type ToolsAuthRequest = {
  aiAnalyticsAuthMode?: 'service' | 'jwt';
  aiPrincipal?: AiServerPrincipal;
};

/**
 * Controllers call this before running a tool: service-mode requests must
 * carry a principal with the `analytics.tools.invoke` capability.
 */
export function assertAnalyticsToolsCapability(
  request: ToolsAuthRequest,
): void {
  if (request.aiAnalyticsAuthMode !== 'service') return;
  if (
    !request.aiPrincipal?.capabilities?.includes(
      ANALYTICS_TOOLS_INVOKE_CAPABILITY,
    )
  ) {
    throw new ForbiddenException(
      'You do not have permission to perform this action',
    );
  }
}

@Injectable()
export class AiAnalyticsToolsGuard implements CanActivate {
  constructor(
    private readonly configService: ConfigService,
    private readonly jwtAuthGuard: JwtAuthGuard,
    private readonly reflector: Reflector,
    @InjectRepository(RolePermission)
    private readonly permissionRepository: Repository<RolePermission>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly principalService: AiAnalyticsPrincipalService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const apiKey = String(request.headers['x-api-key'] || '').trim();
    const expectedKey =
      this.configService.get<string>('shiftSummary.apiKey') || '';

    if (safeCompareSecret(apiKey, expectedKey)) {
      // Service mode: the shared key proves the caller is our Python
      // service, and the signed principal proves who/where this turn is
      // scoped to. There is no trusted org header — scope comes only
      // from the verified principal.
      const principalToken = String(
        request.headers[AI_PRINCIPAL_HEADER] || '',
      ).trim();
      if (!principalToken) {
        throw new UnauthorizedException('AI server principal is required');
      }
      const principal =
        this.principalService.verifyAnalyticsPrincipal(principalToken);
      // X-Org-Id is never trusted for scope. If a caller still sends one
      // that disagrees with the verified principal, treat it as spoofing.
      const headerOrgId = String(request.headers['x-org-id'] || '').trim();
      if (headerOrgId && headerOrgId !== principal.orgId) {
        throw new ForbiddenException(
          'You do not have permission to perform this action',
        );
      }
      request.aiPrincipal = principal;
      request.serviceOrgId = principal.orgId;
      request.aiAnalyticsAuthMode = 'service';
      return true;
    }

    const jwtOk = await this.jwtAuthGuard.canActivate(context);
    if (!jwtOk) return false;

    const user = request.user;
    if (!user?.id) {
      throw new UnauthorizedException('Access denied');
    }

    if (user.role === Roles.SUPERADMIN || user.role === Roles.ADMIN) {
      request.aiAnalyticsAuthMode = 'jwt';
      return true;
    }

    const required = this.reflector.getAllAndOverride<RequiredPermission>(
      DECORATOR_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required) {
      request.aiAnalyticsAuthMode = 'jwt';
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

    const modules = Array.isArray(required.module)
      ? required.module
      : [required.module];
    const actions = Array.isArray(required.action)
      ? required.action
      : [required.action];

    let allowed = false;
    for (const mod of modules) {
      const permission = await this.permissionRepository.findOne({
        where: { roleId: userInfo.role.id, module: mod },
      });
      if (permission && actions.some((action) => Boolean(permission[action]))) {
        allowed = true;
        break;
      }
    }
    if (!allowed) {
      throw new ForbiddenException(
        'You do not have permission to perform this action',
      );
    }

    request.aiAnalyticsAuthMode = 'jwt';
    return true;
  }
}
