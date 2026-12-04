# Org / tenant enforcement on authenticated APIs

Issue #835. This page describes how RiverGrandAPI decides which organization (tenant)
an authenticated request belongs to, and the pattern every Nest module that exposes
API routes must follow.

## The rule

**Trusted org identity comes only from the credential.**

```
login (membership-checked org) → JWT `org_id` claim → JwtAuthGuard → request.orgContext / user.org_id → services
```

- The org is set once, at login (`AuthService.resolveAuthorizedLoginOrg`). It must be
  one of the user's `org_users` memberships. If the client does not ask for an org, it
  is picked only when it is unambiguous: a single membership, or, for multi-org
  users, the seeded `Default Organization` but only when the user is a verified
  member of it. That rule only picks among orgs the user already belongs to and never
  grants access. Otherwise login fails with 401 `Organization context is required`,
  and the client has to send `org_id`.
- Refresh (`POST /auth/refresh-token`) refuses tokens without an `org_id` claim, and
  tokens whose org membership has been revoked. Legacy tokens have to log in again.
- `JwtAuthGuard` (`src/common/guards/jwt-auth.guard.ts`) runs on every authenticated
  route and **fails closed**:
  - no or invalid bearer token → **401**;
  - token without an `org_id` claim → **403** `Organization context is required`;
  - a client-supplied org identifier (`org_id`, `orgId`, `organization_id`,
    `organizationId` in route params, query string or JSON body) that differs from the
    credential org → **403** `Organization mismatch…`. A client org identifier can never
    pick or widen the tenant. It is accepted only when it equals the credential org;
  - on success the resolved org is exposed as `request.orgContext.orgId`.

## Helpers (`src/common/tenant/org-context.ts`)

| Helper | Use |
|--------|-----|
| `requireOrgId(user)` | Get the credential org in a controller or service. Throws 403 when it is missing. Use it instead of `user.org_id ?? ''`, `user.org_id \|\| ''` or `orgId: user.org_id ?? undefined` (an `undefined` TypeORM `where` value **drops the filter** and matches every org). |
| `@OrgId()` | Param decorator: `findAll(@OrgId() orgId: string)`. |
| `assertOrgOwnership(resource, orgId)` | Ownership check for a row loaded by id: returns it, or throws 404 when it belongs to another org, so the row's existence is not disclosed. |
| `enforceOrgContext(request)` | What the guard runs. Use it in custom guards that do their own authentication. |
| `@SkipOrgContext()` | Opt-out for routes that serve **only shared/global reference data** (see below). Needs a justification in review. |

## Pattern for a module

```ts
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('widgets')
export class WidgetsController {
  @Get(':id')
  findOne(@OrgId() orgId: string, @Param('id') id: string) {
    return this.widgets.findOne(orgId, id);
  }
}

// service: always filter org-owned rows by the trusted org, for reads AND before writes
async findOne(orgId: string, id: string) {
  const row = await this.repo.findOne({ where: { id, orgId } });
  return assertOrgOwnership(row, orgId, 'Widget not found');
}

async update(orgId: string, id: string, dto: UpdateWidgetDto) {
  await this.findOne(orgId, id);          // ownership check BEFORE the write
  await this.repo.update({ id, orgId }, dto);
}
```

Checklist:

1. Never read the org from `@Body()`, `@Query()` or `@Param()`, and never add `orgId`
   fields to request DTOs. Take the org from the credential.
2. Every query on an org-owned table filters on `orgId = <credential org>`. Never pass
   an optional or empty org.
3. Load and check ownership before any update or delete by id (`findOne(id, user)`
   followed by the write; never a bare `repo.update(id, …)`).
4. Cross-org lookups return 404 (not found), not 403, so other tenants' ids are not
   disclosed.
5. SUPERADMIN cross-org operations go only through explicit admin routes
   (e.g. `POST/GET/DELETE /organization`). They do not get an implicit bypass of org
   filters.

## Shared reference data vs org-owned data

| Class | Examples | Rule |
|-------|----------|------|
| **Shared / global (read-only)** | location seed data (`/location/*`: states, counties), address autocomplete, system roles and the permission catalog, release updates | No org filter. Read-only through public routes. Writes are admin/seeder only. |
| **Org-owned** | everything with an `org_id` column: patients/clients, visits/shifts, shift schedules, DSP availability, form templates/submissions/folders, files, system configs, tags, groups, chats, announcements, audit/activity logs, integrations, … | Filtered by the credential org on every read and write. |

The routes in the shared row still run `JwtAuthGuard`, so every authenticated call
carries org context. `@SkipOrgContext()` is not used anywhere today.

## Route inventory (summary)

- **Unauthenticated**: `/auth/*` login / OTP / password flows, `/health`,
  `/public/dsp-application` (link token), `/dsp-match-offer` (offer token),
  `/medication-support/public` (signed kiosk session). These routes do not use JWT org
  context. Each one is scoped by its own signed or opaque token, and that token carries
  the org server-side.
- **Service-to-service**: `/ai-analytics/tools*` with `x-api-key` uses a signed AI
  principal whose `orgId` is the scope (no trusted org header). With a JWT it goes
  through `JwtAuthGuard`.
- **Authenticated (JWT)**: all other controllers (`@UseGuards(JwtAuthGuard, …)`): DSP
  app, admin app, family portal. They are all org-enforced by the guard.
- **SUPERADMIN-only org admin**: `/organization` create/list/delete. `GET/PATCH
  /organization/:id` must match the caller org.
- `OrgUserController` (`/org-user`) is an unregistered scaffold with stub responses,
  so it is not routed. If it is ever wired up, it has to adopt this pattern first.

## Changes made for #835

- `JwtAuthGuard` enforces org context (403 without it, 403 on foreign client org ids).
- `validateOrganization()` no longer falls back to the Default Organization when no id
  is given. Login uses the Default Organization only as a tie-breaker among the user's
  verified memberships. Set/reset password attributes activity logs to the user's own
  membership instead of the default org.
- Refresh tokens need an `org_id` claim that is still a membership.
- Replaced the `org_id ?? ''` / `?? undefined` / `|| ''` fallbacks in audit logs, DSP
  match, DSP availability, shift schedule, shift handoff, care availability and visit AI
  helpers with `requireOrgId`.
- Shift schedule pause/resume/end now check ownership before writing. Before, a
  cross-org id was updated first and returned 404 only afterwards.

## Tests

- `src/common/tenant/org-context.spec.ts`: unit tests for the helpers.
- `src/modules/auth/auth.service.spec.ts`: the default org is never granted to a
  non-member, and the refresh token org claim.
- `test/org-tenant-enforcement.e2e-spec.ts`: real `JwtAuthGuard` and `JwtStrategy`
  against `/shift-schedule` (no DB). Covers allow for own org, cross-org read and write
  deny, missing-org deny, and `org_id` escalation deny.

The seed data still creates a `Default Organization` (`DEFAULT_ORGANIZATION_NAME`) for
local and demo databases. That is seed data only. No request path falls back to it.
