import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { Response } from 'express';

/**
 * Attaches `X-App-Version` to every HTTP response so the frontend can detect
 * backend deploys mid-session and trigger a cache-busting reload.
 *
 * The value comes from `APP_VERSION` (set to the git SHA in the ECS task
 * definition by the deploy workflow). Falls back to `'dev'` locally.
 */
@Injectable()
export class AppVersionInterceptor implements NestInterceptor {
  private readonly version: string;

  constructor() {
    this.version = process.env.APP_VERSION ?? 'dev';
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = context.switchToHttp().getResponse<Response>();
    res.setHeader('X-App-Version', this.version);
    return next.handle();
  }
}
