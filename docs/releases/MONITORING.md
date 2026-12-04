# Crash and error monitoring

All platforms report to the existing Sentry organisation, one project per
platform, tagged by environment (`testing`, `staging`, `production`) and
release.

## Backend API (this repo)

- `src/instrument.ts` initialises `@sentry/nestjs` and is the first import in
  `src/main.ts`, so errors during bootstrap are captured too.
- Enabled only when `SENTRY_DSN` is set (Secrets Manager per environment).
  `SENTRY_ENVIRONMENT` and `SENTRY_RELEASE` come from the ECS task definition;
  `SENTRY_RELEASE` should equal `APP_VERSION` (git SHA) so errors map to a deploy.
- Auth headers, cookies and password/token fields are scrubbed before send;
  `/api/health` noise is dropped.

## Mobile builds (mobile repo)

1. Install `@sentry/capacitor` with the matching `@sentry/<framework>` SDK in
   the mobile repo. This is a native dependency, so it ships as a **store build**.
2. Initialise it as early as possible with:
   - `dsn`: the mobile project's DSN for that environment (from the build's
     environment config / CI secrets, never committed),
   - `environment`: `testing` / `staging` / `production`,
   - `release`: `<bundle id>@<version>+<build number>`, `dist`: build number.
3. Upload iOS dSYMs, Android ProGuard/R8 mappings and web source maps from the
   mobile CI so native and JS crashes symbolicate.
4. Tag events with `apiVersion` from `GET /api/health/compatibility` so
   errors can be correlated with backend releases.
5. Apply the same scrubbing rules as the backend (`sendDefaultPii: false`,
   no auth tokens, no client PHI in breadcrumbs).

## Hosted web app (frontend repo)

Use `@sentry/browser` (or the framework SDK) with `release` set to the web
build SHA and upload source maps on deploy.

## Alerts and release health

- Alert rule per project: new issue in `production`, and error rate above the
  7-day baseline within 1 h of a release → notify the release owner.
- Mobile: watch crash-free sessions / users in Sentry Release Health; a drop
  below 99.5 % for a new build triggers the
  [rollback / hotfix](./ROLLBACK-AND-HOTFIX.md) process.
- The release checklist requires a Sentry check at 1 h and 24 h after deploy.
