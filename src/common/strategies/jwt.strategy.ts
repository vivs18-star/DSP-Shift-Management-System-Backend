import { AuthTokenPayload } from '@common/types';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthSessionService } from '@modules/auth/auth-session.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly authSessionService: AuthSessionService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: (configService.get('jwt.jwtSecret') ||
        process.env.JWT_SECRET)!,
    });
  }

  async validate(payload: AuthTokenPayload) {
    if (!payload?.id) {
      throw new UnauthorizedException('Invalid token payload');
    }
    // Refresh tokens live longer than access tokens and may only be exchanged
    // at POST /auth/refresh-token — never accepted as a bearer credential.
    if (payload.token_type === 'refresh') {
      throw new UnauthorizedException('Refresh token cannot be used as bearer');
    }
    // MED-SEC-01: a deactivated/removed user, or a session whose login_key was
    // revoked (logout, password change, refresh-token reuse), stops working
    // here instead of keeping its access token for up to 24 hours. The check
    // is cached briefly per worker so it is not a DB hit on every request.
    await this.authSessionService.assertAccessSessionUsable(
      payload.id,
      payload.login_key,
    );
    return {
      id: payload.id,
      email: payload.email,
      role: payload.role,
      role_id: payload.role_id,
      org_id: payload.org_id,
      is_seeded_superadmin: payload.is_seeded_superadmin,
      login_key: payload.login_key,
      exp: payload.exp,
      iat: payload.iat,
    };
  }
}
