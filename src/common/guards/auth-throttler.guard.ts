import { ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { isLoginThrottleExempt } from '@config/login-throttle.config';

export const CI_QA_LOGIN_THROTTLE_EXEMPT_KEY = 'ciQaLoginThrottleExempt';

/**
 * Marks a login route whose throttle CI/QA accounts skip on the testing
 * environment (see src/config/login-throttle.config.ts).
 */
export const CiQaLoginThrottleExempt = () =>
  SetMetadata(CI_QA_LOGIN_THROTTLE_EXEMPT_KEY, true);

/**
 * ThrottlerGuard that leaves every route's limits unchanged, except that a
 * route marked `@CiQaLoginThrottleExempt()` is not throttled (and its counter
 * is not raised) when the login email in the request body is a CI/QA account
 * and the app runs on the testing environment. The email comes from the body
 * because this guard runs before the local strategy populates `req.user`.
 */
@Injectable()
export class AuthThrottlerGuard extends ThrottlerGuard {
  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    if (await super.shouldSkip(context)) return true;
    if (context.getType() !== 'http') return false;

    const marked = this.reflector.get<boolean | undefined>(
      CI_QA_LOGIN_THROTTLE_EXEMPT_KEY,
      context.getHandler(),
    );
    if (!marked) return false;

    const req = context
      .switchToHttp()
      .getRequest<{ body?: Record<string, unknown> }>();
    return isLoginThrottleExempt(req?.body?.email);
  }
}
