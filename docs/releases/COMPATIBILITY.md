# Compatibility and deployment paths

## Version identifiers

| Identifier | Where it lives | Meaning |
| --- | --- | --- |
| `API_VERSION` | `src/common/constants/api-compatibility.ts` | Semantic version of the backend API contract |
| `MIN_SUPPORTED_APP_VERSION` | same file (runtime override `MOBILE_MIN_SUPPORTED_APP_VERSION`) | Oldest native build allowed to use this backend; older builds must update |
| `LATEST_APP_VERSION` | same file (runtime override `MOBILE_LATEST_APP_VERSION`) | Newest store build; older supported builds get a soft "update available" prompt |
| `APP_VERSION` / `buildVersion` | ECS task definition (git SHA) | Exact backend build that is deployed |
| Mobile version + build number | mobile repo (`Info.plist` / `build.gradle`) | Marketing version (`x.y.z`) and store build number |

`API_VERSION` bump rules:

- **PATCH** – bug fix, no contract change.
- **MINOR** – backward-compatible addition (new endpoint, new optional field).
- **MAJOR** – breaking change (removed/renamed field or endpoint, changed
  semantics, new required input). A MAJOR bump needs a store build that
  supports the new contract to be live first, and `MIN_SUPPORTED_APP_VERSION`
  raised to that build.

## Runtime compatibility check

```
GET /api/health/compatibility?appVersion=1.2.3
```

Public, no auth. Response `data`:

```json
{
  "apiVersion": "1.0.0",
  "minSupportedAppVersion": "1.0.0",
  "latestAppVersion": "1.0.0",
  "appVersion": "1.2.3",
  "status": "supported",
  "buildVersion": "<git sha>"
}
```

`status` is `supported`, `update_recommended` (below latest) or
`update_required` (below minimum, block the app and link to the store). It is
`null` when `appVersion` is omitted. A malformed `appVersion` returns 400.
The mobile app should call this on launch and on resume.

## Compatibility matrix

Update this table in every release that ships a store build or changes
`API_VERSION`. Keep rows for every build still available in the stores.

| Mobile version | iOS build | Android build | Released | Min API version | Max tested API version | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1.0.0 | — | — | — | 1.0.0 | 1.0.0 | supported |

| API version | First backend release | Min supported app version | Latest app version | Notes |
| --- | --- | --- | --- | --- |
| 1.0.0 | RG-MOB-12 | 1.0.0 | 1.0.0 | Baseline; compatibility endpoint introduced |

## Web update or store build?

The hosted web app is loaded by the native shell, so most UI changes ship
without a store build. Use the highest matching row for the release.

| Change | Path | Why |
| --- | --- | --- |
| Backend fix or internal refactor, no contract change | **Backend only** | No client change |
| Additive API change (new endpoint, optional field) | **Backend only** (MINOR bump) | Old clients ignore it |
| Backward-compatible DB migration | **Backend only** | Must also be rollback safe |
| Web UI, copy, styling, client-side logic in the hosted bundle | **Web update** | Served from CloudFront; picked up on reload (`X-App-Version`) |
| Feature flags / remote config changes | **Web update** | No binary change |
| Breaking API contract change | **Store build** + MAJOR bump + raise min app version | Installed builds would break |
| New or upgraded Capacitor / native plugin, native SDK (e.g. Sentry native) | **Store build** | Native code is in the binary |
| New OS permission (camera, location, notifications), entitlement, privacy manifest | **Store build** | Requires store review |
| App icon, splash screen, app name, deep-link / universal-link config | **Store build** | Part of the binary |
| Change to the bundled (offline) web assets or shell start URL | **Store build** | Shipped inside the binary |
| Push-notification certificates / keys | **Backend only** (ops) | Server-side config |

If you are unsure, treat it as a store build and ask the release owner.
