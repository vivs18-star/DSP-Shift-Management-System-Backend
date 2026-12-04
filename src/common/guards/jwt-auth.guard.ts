import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import {
  enforceOrgContext,
  type OrgScopedRequest,
  SKIP_ORG_CONTEXT_KEY,
} from '@common/tenant/org-context';

/**
 * Standard guard for authenticated API routes.
 *
 * 1. Verifies the bearer JWT (passport `jwt` strategy) → 401 when missing/invalid.
 * 2. Enforces org/tenant context (fail-closed):
 *    - the credential must carry an `org_id` claim → otherwise 403;
 *    - client-supplied org identifiers (`org_id`, `orgId`, `organization_id`,
 *      `organizationId` in params/query/body) must equal the credential org
 *      → otherwise 403;
 *    - the resolved org is exposed as `request.orgContext.orgId`.
 *
 * Routes serving only shared/global reference data may opt out with
 * `@SkipOrgContext()`.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const result = super.canActivate(context) as Promise<boolean>;
    if (!(await result)) return false;
    this.assertOrgContext(context);
    return true;
  }

  /** Org-context enforcement step, run after the credential is verified. */
  assertOrgContext(context: ExecutionContext): void {
    const skip = this.reflector.getAllAndOverride<boolean>(
      SKIP_ORG_CONTEXT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (skip) return;
    enforceOrgContext(context.switchToHttp().getRequest<OrgScopedRequest>());
  }
}
