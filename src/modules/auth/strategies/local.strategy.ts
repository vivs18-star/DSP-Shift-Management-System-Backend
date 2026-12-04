import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-local';
import { Request } from 'express';
import { AuthService } from '../auth.service';
import { ActivityLogsService } from '@modules/activity-logs/activity-logs.service';
import { ACTIVITY_LOGS } from '@common/constants';

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy, 'local') {
  constructor(
    private readonly authService: AuthService,
    private readonly activityLogger: ActivityLogsService,
  ) {
    super({
      usernameField: 'email',
      passwordField: 'password',
      passReqToCallback: true,
    });
  }

  async validate(req: Request, email: string, password: string) {
    const rawOrgId = req.body?.org_id;
    const requestedOrgId =
      typeof rawOrgId === 'string' && rawOrgId.trim()
        ? rawOrgId.trim()
        : undefined;

    const user = await this.authService.validateUser(email, password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (!user.isActive) {
      void this.activityLogger.failure(ACTIVITY_LOGS.LOGIN, {
        actorUserId: user.id,
        resource: 'Auth',
        description: `Login attempt for inactive user ${email}`,
        orgId: requestedOrgId,
      });
      throw new UnauthorizedException('User is not active');
    }

    if (user.mustChangePassword) {
      throw new ForbiddenException('Password change required');
    }

    let authorizedOrgId: string;
    try {
      authorizedOrgId = await this.authService.resolveAuthorizedLoginOrg(
        user.id,
        requestedOrgId,
      );
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        void this.activityLogger.failure(ACTIVITY_LOGS.LOGIN, {
          actorUserId: user.id,
          resource: 'Auth',
          description: `Organization not authorized for login attempt ${email}`,
          orgId: requestedOrgId,
        });
      }
      throw error;
    }

    return { ...user, orgId: authorizedOrgId };
  }
}
