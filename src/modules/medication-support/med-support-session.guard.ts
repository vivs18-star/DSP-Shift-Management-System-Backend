import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import {
  MED_SUPPORT_JWT_TYP,
  type MedSupportSessionPayload,
} from './med-support-session.types';

@Injectable()
export class MedSupportSessionGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<Request & { medSupportSession?: MedSupportSessionPayload }>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Medication support session required');
    }
    const token = header.slice(7).trim();
    if (!token) {
      throw new UnauthorizedException('Medication support session required');
    }

    let payload: MedSupportSessionPayload;
    try {
      payload = this.jwtService.verify<MedSupportSessionPayload>(token);
    } catch {
      throw new UnauthorizedException(
        'Invalid or expired medication support session',
      );
    }

    if (
      payload?.typ !== MED_SUPPORT_JWT_TYP ||
      !payload.patientId ||
      !payload.orgId
    ) {
      throw new UnauthorizedException('Invalid medication support session');
    }

    const accessToken = req.params?.accessToken;
    if (accessToken && payload.accessToken !== accessToken) {
      throw new UnauthorizedException('Session does not match this link');
    }

    req.medSupportSession = payload;
    return true;
  }
}

export const MedSupportSession = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): MedSupportSessionPayload => {
    const req = ctx.switchToHttp().getRequest<{
      medSupportSession?: MedSupportSessionPayload;
    }>();
    if (!req.medSupportSession) {
      throw new UnauthorizedException('Medication support session required');
    }
    return req.medSupportSession;
  },
);
