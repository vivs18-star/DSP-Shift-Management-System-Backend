# Release management (web + mobile)

One release process covers the backend API, the hosted web app and the native
(Capacitor) mobile builds. The mobile app and web frontend live in their own
repositories; this folder is the shared source of truth for how releases are
planned, checked, shipped, monitored and rolled back.

| Document | What it covers |
| --- | --- |
| [RELEASE-CHECKLIST.md](./RELEASE-CHECKLIST.md) | Per-release checklist: owner, compatibility check, test evidence, deployment decision, plus the shared regression suite |
| [COMPATIBILITY.md](./COMPATIBILITY.md) | Native build versions vs. supported backend API versions, and the "web update vs store build" decision table |
| [MONITORING.md](./MONITORING.md) | Crash and error monitoring (Sentry) for the API, web and mobile builds |
| [ROLLBACK-AND-HOTFIX.md](./ROLLBACK-AND-HOTFIX.md) | Rollback and hotfix procedures for backend, web and mobile |
| [RELEASE-NOTES-TEMPLATE.md](./RELEASE-NOTES-TEMPLATE.md) | Template for the release notes produced for every mobile release |
| `notes/` | One release-notes file per mobile release (`notes/mobile-<version>.md`) |

## Lifecycle of a release

1. **Plan** – the release owner opens a release PR (promotion PR
   `testing` → `staging` → `development-aws`) and pastes the
   [release checklist](./RELEASE-CHECKLIST.md) into its description.
2. **Classify** – every change in the release is classified with the
   [decision table](./COMPATIBILITY.md#web-update-or-store-build) as
   *backend only*, *web update* or *store build*.
3. **Check compatibility** – call
   `GET /api/health/compatibility?appVersion=<version>` on the target
   environment for every native build still in the stores, and update the
   [compatibility matrix](./COMPATIBILITY.md#compatibility-matrix).
4. **Test** – run the [regression suite](./RELEASE-CHECKLIST.md#regression-suite)
   and link the evidence in the checklist.
5. **Decide** – the owner records go / no-go and the deployment path.
6. **Ship** – merge the promotion PR (backend deploys via the ECS workflow,
   see [DEPLOYMENT.md](../../DEPLOYMENT.md)); web deploys via the frontend
   pipeline; store builds are submitted from the mobile repo.
7. **Watch** – monitor Sentry for 24 h (see [MONITORING.md](./MONITORING.md)).
8. **Publish notes** – commit `notes/mobile-<version>.md` for mobile releases.

## Release train

The default cadence is a **weekly release train**:

| Day | Step |
| --- | --- |
| Monday | Cut-off: everything merged to `testing` is in the train |
| Tuesday–Wednesday | QA on `testing`, regression suite, promote to `staging` |
| Thursday | Go / no-go, promote to production; submit store build if the train contains one |
| Friday | Monitoring only, no production deploys except hotfixes |

Store builds ride the train but are only cut when the train contains a
*store build* change; otherwise the train ships as backend/web only. Hotfixes
are the only exception to the train and follow
[ROLLBACK-AND-HOTFIX.md](./ROLLBACK-AND-HOTFIX.md). The cadence can be
changed by editing this file; no code depends on it.
