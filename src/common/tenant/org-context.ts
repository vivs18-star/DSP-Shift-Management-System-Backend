import {
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
  SetMetadata,
} from '@nestjs/common';
import type { AuthTokenPayload } from '@common/types';

/**
 * Org/tenant enforcement for authenticated API requests.
 *
 * Trusted organization identity flows ONLY from the verified credential
 * (the `org_id` claim of the JWT, issued at login after membership checks)
 * → `JwtAuthGuard` → controllers/services. It is never read from the
 * request body, query string or route params, and there is no fallback to a
 * default organization: a credential without org context is rejected (403).
 *
 * See `docs/ORG-TENANT-ENFORCEMENT.md` for the pattern other modules follow.
 */

export const ORG_CONTEXT_REQUIRED_MESSAGE = 'Organization context is required';

export const ORG_CONTEXT_MISMATCH_MESSAGE =
  'Organization mismatch: requests may only target the organization of the authenticated credential';

/** Request keys a client could use to try to pick (escalate to) another org. */
export const CLIENT_ORG_ID_KEYS = [
  'org_id',
  'orgId',
  'organization_id',
  'organizationId',
] as const;

/** Metadata key for routes that are explicitly exempt from org enforcement. */
export const SKIP_ORG_CONTEXT_KEY = 'skipOrgContext';

/**
 * Opt a route (or controller) out of org-context enforcement in
 * `JwtAuthGuard`. Only for routes that serve shared, global reference data
 * and never read or write org-owned rows. Every use must be justified in the
 * code review; the default is enforced.
 */
export const SkipOrgContext = () => SetMetadata(SKIP_ORG_CONTEXT_KEY, true);

export interface OrgContext {
  orgId: string;
}

export interface OrgScopedRequest {
  user?: Partial<AuthTokenPayload> | null;
  params?: unknown;
  query?: unknown;
  body?: unknown;
  orgContext?: OrgContext;
}

/**
 * Returns the organization of the authenticated credential, or throws
 * 403 Forbidden when the credential carries no org context. Never falls back
 * to a default organization.
 */
export function requireOrgId(
  user: Partial<AuthTokenPayload> | null | undefined,
): string {
  const raw = user?.org_id;
  const orgId = typeof raw === 'string' ? raw.trim() : '';
  if (!orgId) {
    throw new ForbiddenException(ORG_CONTEXT_REQUIRED_MESSAGE);
  }
  return orgId;
}

function collectClientOrgIds(source: unknown): string[] {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return [];
  }
  const record = source as Record<string, unknown>;
  const values: string[] = [];
  for (const key of CLIENT_ORG_ID_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
    const raw = record[key];
    const list: unknown[] = Array.isArray(raw) ? raw : [raw];
    for (const value of list) {
      if (value === undefined || value === null) continue;
      const normalized =
        typeof value === 'string' ? value.trim() : JSON.stringify(value);
      // Blank values are treated as "not supplied".
      if (normalized === '') continue;
      values.push(normalized);
    }
  }
  return values;
}

/**
 * Rejects (403) any client-supplied organization identifier in params, query
 * or body that does not equal the credential org. Client org identifiers can
 * therefore never escalate access to another tenant.
 */
export function assertNoForeignOrgIdentifiers(
  request: OrgScopedRequest,
  orgId: string,
): void {
  const expected = orgId.toLowerCase();
  for (const source of [request.params, request.query, request.body]) {
    for (const supplied of collectClientOrgIds(source)) {
      if (supplied.toLowerCase() !== expected) {
        throw new ForbiddenException(ORG_CONTEXT_MISMATCH_MESSAGE);
      }
    }
  }
}

/**
 * Resolves and enforces org context for an authenticated request:
 * requires the credential org, rejects foreign client org identifiers and
 * exposes the resolved org as `request.orgContext`.
 */
export function enforceOrgContext(request: OrgScopedRequest): OrgContext {
  const orgId = requireOrgId(request.user);
  assertNoForeignOrgIdentifiers(request, orgId);
  const context: OrgContext = { orgId };
  request.orgContext = context;
  return context;
}

/**
 * Resource ownership check: returns the resource when it belongs to `orgId`,
 * otherwise throws 404 (so other tenants' resources are not even disclosed
 * as existing).
 */
export function assertOrgOwnership<T extends { orgId?: string | null }>(
  resource: T | null | undefined,
  orgId: string,
  notFoundMessage = 'Resource not found',
): T {
  if (
    !resource ||
    !resource.orgId ||
    !orgId ||
    resource.orgId.toLowerCase() !== orgId.toLowerCase()
  ) {
    throw new NotFoundException(notFoundMessage);
  }
  return resource;
}

/**
 * Param decorator returning the trusted org id of the authenticated
 * credential (403 when absent). Use instead of reading `org_id` from
 * the request or falling back with `?? ''`.
 */
export const OrgId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest<OrgScopedRequest>();
    return request.orgContext?.orgId ?? requireOrgId(request.user);
  },
);
