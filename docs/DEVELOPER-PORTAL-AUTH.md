# Developer Portal authentication & tenant-scoped roles (P1)

Issue: #836. Module: `src/modules/developer-portal`.

## Decision: password + JWT, separate from DSP/Admin auth

P1 reuses the platform's existing approach (bcrypt passwords + signed JWT
bearer tokens via `@nestjs/jwt`) instead of adding an external IdP. Full SSO
federation is out of scope for P1.

Developer Portal accounts are **not** DSP/Admin users:

| | DSP/Admin product | Developer Portal |
| --- | --- | --- |
| Table | `users` (+ `org_users`) | `portal_users` |
| Roles | `Roles` enum / `roles` table | `PortalRole` enum |
| Login | `POST /api/auth/login` | `POST /api/developer-portal/auth/login` |
| Token check | `JwtStrategy` (`JwtAuthGuard`) | `PortalAuthGuard` |
| Audit | `audit_logs` | `portal_audit_logs` |

The two token types cannot be swapped:

- Portal tokens have no `id` claim, so `JwtStrategy` rejects them.
- `PortalAuthGuard` requires `aud = "dev-portal"`, `product = "dev-portal"` and
  `token_use = "portal_access"`. DSP/Admin tokens have none of these.
- Portal tokens are signed with `PORTAL_JWT_SECRET` when it is set, and
  otherwise with `JWT_SECRET`. Setting a separate `PORTAL_JWT_SECRET` in each
  environment is recommended.

Portal accounts point at an existing organization (`portal_users.org_id →
organizations.id`). This reuses the RiverGrand customer/org identifiers.

## Roles

| Role | Scope | Can | Cannot |
| --- | --- | --- | --- |
| `DEVELOPER` | one org | read/write own org's apps (`apps:read`, `apps:write`) | anything else |
| `TENANT_DEVELOPER_ADMIN` | one org | developer permissions + view team, change teammate roles between `DEVELOPER` / `TENANT_DEVELOPER_ADMIN` (`team:read`, `team:manage`) | approve Production, grant scopes, view raw secrets, assign routes/usage plans, approve users, assign internal roles, change own role, touch other orgs |
| `ALTIS_SYSTEM_ADMIN` | internal, all orgs | every permission: approve/enable/disable users, assign roles, approve Production, grant scopes, assign routes and usage plans, act across orgs | disable or re-role their own account |

The permission matrix lives in `PORTAL_ROLE_PERMISSIONS`
(`developer-portal.constants.ts`). Endpoints declare what they need with
`@RequirePortalPermission(...)`, and `PortalAuthGuard` checks it on the
server. Services check permissions again (defence in depth). Hiding something
in the UI is never what keeps it safe.

Future Production-approval, scope-grant, raw-secret and route/usage-plan
endpoints must use `PortalAuthGuard` with the matching permission
(`production:approve`, `scopes:grant`, `secrets:view-raw`, `routes:assign`).
Only `ALTIS_SYSTEM_ADMIN` holds those permissions.

## Account lifecycle

1. `POST /api/developer-portal/auth/register` (public, rate limited) creates a
   `DEVELOPER` account with status `PENDING_APPROVAL`, linked to the given
   organization. The response is the same whether or not the email exists, so
   it cannot be used to find out which accounts exist.
2. An Altis System Administrator approves the account with
   `PATCH /api/developer-portal/admin/users/:id/status` and
   `{ "status": "ENABLED" }`. The same endpoint sets `DISABLED` to disable an
   account.
3. Only `ENABLED` accounts can sign in. `PortalAuthGuard` reloads the account
   on **every** request, so disabling a user, changing their role or moving
   their org takes effect at once, without waiting for the token to expire.

The first Altis System Administrator comes from `AltisSystemAdminSeeder`. It
runs only when `PORTAL_ADMIN_EMAIL` and `PORTAL_ADMIN_PASSWORD` (12 characters
or more) are set.

## Org resolution: exactly one org per session

- At login, the org comes from the account's single `org_id`. Clients cannot
  send or choose an org, and P1 has no org switcher.
- If an external account has no org, or its org has been deleted, login fails.
- The token's `org_id` must match the account's current org on every request.
  Otherwise the request is rejected and the user must sign in again.
- Tenant endpoints (`/developer-portal/team`) always filter by the session
  org. A user from another org gets the same "not found" answer as a missing
  user.
- `ALTIS_SYSTEM_ADMIN` sessions have `org_id = null` and work across orgs only
  through the `/developer-portal/admin/*` endpoints.

## Token claims

```json
{
  "sub": "<portal user id>",
  "email": "dev@example.com",
  "role": "DEVELOPER | TENANT_DEVELOPER_ADMIN | ALTIS_SYSTEM_ADMIN",
  "org_id": "<organization id> | null (Altis admin only)",
  "product": "dev-portal",
  "token_use": "portal_access",
  "aud": "dev-portal",
  "iat": 0,
  "exp": 0
}
```

Access tokens last 8 hours. There is no refresh token in P1: users sign in
again. `GET /api/developer-portal/auth/me` returns the resolved session (user,
org, role, product, permissions).

## Audit

Every privileged portal action writes a row to `portal_audit_logs`:

- user status changes
- role changes, by an Altis admin or by a tenant admin within their own org
- cross-org user listings

Each row records the actor, the actor's role and session org, the target org
and target user, and `cross_org`. `cross_org` is true when the actor acted
outside their session org, which is always the case for Altis admin actions.
If the audit row cannot be written, the action fails.

## Endpoints

| Method | Path | Who |
| --- | --- | --- |
| POST | `/api/developer-portal/auth/register` | public |
| POST | `/api/developer-portal/auth/login` | public |
| GET | `/api/developer-portal/auth/me` | any enabled portal user |
| GET | `/api/developer-portal/team` | `TENANT_DEVELOPER_ADMIN`, `ALTIS_SYSTEM_ADMIN`* |
| PATCH | `/api/developer-portal/team/:id/role` | `TENANT_DEVELOPER_ADMIN`, `ALTIS_SYSTEM_ADMIN`* |
| GET | `/api/developer-portal/admin/users?orgId=&status=` | `ALTIS_SYSTEM_ADMIN` |
| PATCH | `/api/developer-portal/admin/users/:id/status` | `ALTIS_SYSTEM_ADMIN` |
| PATCH | `/api/developer-portal/admin/users/:id/role` | `ALTIS_SYSTEM_ADMIN` |

\* The team endpoints need an org session, so Altis admins use the admin
endpoints instead.

## Out of scope (P2)

- Membership in more than one org, and org switching
- SSO / IdP federation
- Refresh tokens and password reset for portal accounts
