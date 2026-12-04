import {
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  PORTAL_ACCESS_TOKEN_TTL_SECONDS,
  PORTAL_PRODUCT,
  PORTAL_TOKEN_AUDIENCE,
  PORTAL_TOKEN_USE,
  PortalRole,
  isPortalRole,
} from './developer-portal.constants';
import type {
  PortalSessionContext,
  PortalTokenClaims,
} from './developer-portal.types';

const INSECURE_DEFAULT_SECRET = 'defaultSecretKey';

/**
 * Signs and verifies Developer Portal access tokens. Portal tokens carry
 * `aud: dev-portal` and `token_use: portal_access`, and no `id` claim, so
 * they are never accepted by the DSP/Admin JwtStrategy (and vice versa).
 */
@Injectable()
export class PortalTokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private secret(): string {
    const secret =
      process.env.PORTAL_JWT_SECRET?.trim() ||
      this.configService.get<string>('jwt.jwtSecret') ||
      process.env.JWT_SECRET;
    if (!secret || secret === INSECURE_DEFAULT_SECRET) {
      throw new InternalServerErrorException(
        'Developer portal token signing is not configured',
      );
    }
    return secret;
  }

  sign(session: {
    userId: string;
    email: string;
    role: PortalRole;
    orgId: string | null;
  }): { accessToken: string; expiresIn: number } {
    const payload = {
      sub: session.userId,
      email: session.email,
      role: session.role,
      org_id: session.orgId,
      product: PORTAL_PRODUCT,
      token_use: PORTAL_TOKEN_USE,
    };
    const accessToken = this.jwtService.sign(payload, {
      secret: this.secret(),
      audience: PORTAL_TOKEN_AUDIENCE,
      expiresIn: PORTAL_ACCESS_TOKEN_TTL_SECONDS,
    });
    return { accessToken, expiresIn: PORTAL_ACCESS_TOKEN_TTL_SECONDS };
  }

  /** Verifies signature, expiry, audience and claim shape. */
  verify(token: string): PortalSessionContext {
    let claims: PortalTokenClaims;
    try {
      claims = this.jwtService.verify<PortalTokenClaims>(token, {
        secret: this.secret(),
        audience: PORTAL_TOKEN_AUDIENCE,
      });
    } catch (error) {
      if (error instanceof InternalServerErrorException) throw error;
      throw new UnauthorizedException('Invalid or expired portal session');
    }

    if (
      !claims ||
      claims.token_use !== PORTAL_TOKEN_USE ||
      claims.product !== PORTAL_PRODUCT ||
      typeof claims.sub !== 'string' ||
      !claims.sub ||
      !isPortalRole(claims.role)
    ) {
      throw new UnauthorizedException('Invalid portal session');
    }

    const isInternal = claims.role === PortalRole.ALTIS_SYSTEM_ADMIN;
    const orgId = typeof claims.org_id === 'string' ? claims.org_id : null;
    // External sessions must always carry exactly one org context.
    if (!isInternal && !orgId) {
      throw new UnauthorizedException('Portal session has no organization');
    }

    return {
      userId: claims.sub,
      email: claims.email,
      role: claims.role,
      orgId: isInternal ? null : orgId,
      product: claims.product,
      isInternal,
    };
  }
}
