import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { DeveloperApplicationsService } from './developer-applications.service';
import {
  SANDBOX_API_KEY_HEADER,
  type SandboxPrincipal,
} from './developer-applications.constants';

type SandboxRequest = Request & { sandboxPrincipal?: SandboxPrincipal };

const CREDENTIAL_REQUIRED_MESSAGE = 'Sandbox credential required';
const INVALID_CREDENTIAL_MESSAGE = 'Invalid or revoked Sandbox credential';

const headerValue = (value: string | string[] | undefined): string | null => {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
};

/**
 * Authenticates Sandbox API surfaces with either an `x-api-key` header or a
 * `Authorization: Bearer <machine access token>` obtained from
 * `POST /api/sandbox/token`. Revoked or rotated credentials (and tokens
 * minted from them) are rejected. User session JWTs are rejected because they
 * do not carry the Sandbox audience.
 */
@Injectable()
export class SandboxCredentialGuard implements CanActivate {
  constructor(
    private readonly developerApplicationsService: DeveloperApplicationsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<SandboxRequest>();
    const apiKey = headerValue(req.headers[SANDBOX_API_KEY_HEADER]);
    const authorization = headerValue(req.headers.authorization);

    let principal: SandboxPrincipal | null = null;
    if (apiKey) {
      principal =
        await this.developerApplicationsService.authenticateApiKey(apiKey);
    } else if (authorization?.startsWith('Bearer ')) {
      const token = authorization.slice(7).trim();
      principal =
        await this.developerApplicationsService.authenticateMachineToken(
          token,
        );
    } else {
      throw new UnauthorizedException(CREDENTIAL_REQUIRED_MESSAGE);
    }

    if (!principal) {
      throw new UnauthorizedException(INVALID_CREDENTIAL_MESSAGE);
    }
    req.sandboxPrincipal = principal;
    return true;
  }
}

export const CurrentSandboxPrincipal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): SandboxPrincipal => {
    const req = ctx.switchToHttp().getRequest<SandboxRequest>();
    if (!req.sandboxPrincipal) {
      throw new UnauthorizedException(CREDENTIAL_REQUIRED_MESSAGE);
    }
    return req.sandboxPrincipal;
  },
);
